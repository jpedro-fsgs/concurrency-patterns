/**
 * Simulador de Concorrência — Lógica do Frontend
 * Gerencia a SPA, conexão SSE, e animações do buffer circular.
 */

// ============================================
// ESTADO GLOBAL
// ============================================

let currentDemo = null;
let eventSource = null;
let bufferState = [null, null, null, null, null];
let inPointer = 0;
let outPointer = 0;
let itemsProduced = 0;
const TOTAL_ITEMS = 15;
const BUFFER_SIZE = 5;

// Metadados dos demos para configurar o header da execução
const DEMO_INFO = {
  c_race:      { title: 'Race Condition',      lang: 'C',  langClass: 'lang-c',  isRace: true },
  c_deadlock:  { title: 'Deadlock Silencioso',  lang: 'C',  langClass: 'lang-c',  isRace: false },
  c_correct:   { title: 'Solução com Mutex',    lang: 'C',  langClass: 'lang-c',  isRace: false },
  go_deadlock: { title: 'Deadlock Detectado',   lang: 'Go', langClass: 'lang-go', isRace: false },
  go_correct:  { title: 'Solução com Canais',   lang: 'Go', langClass: 'lang-go', isRace: false },
};

// ============================================
// NAVEGAÇÃO ENTRE VIEWS
// ============================================

function showView(viewId) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(viewId).classList.add('active');
}

// ============================================
// CONTROLE DE DEMOS
// ============================================

function selectDemo(demoName) {
  currentDemo = demoName;
  resetState();

  // Configurar header
  const info = DEMO_INFO[demoName];
  document.getElementById('exec-title').textContent = info.title;

  const badge = document.getElementById('exec-lang-badge');
  badge.textContent = info.lang;
  badge.className = 'lang-badge ' + info.langClass;

  // Mostrar view correta (race condition vs buffer)
  document.getElementById('buffer-view').style.display = info.isRace ? 'none' : 'block';
  document.getElementById('race-view').style.display = info.isRace ? 'block' : 'none';

  // Configurar estado inicial dos botões
  document.getElementById('btn-start').disabled = false;
  document.getElementById('btn-stop').disabled = true;

  // Trocar para a view de execução
  showView('exec-view');

  addLogEntry(`Cenário "${info.title}" selecionado. Clique em "Iniciar" para rodar a simulação.`, 'info');
}

async function startDemo() {
  if (!currentDemo) return;

  // Habilitar/Desabilitar botões
  document.getElementById('btn-start').disabled = true;
  document.getElementById('btn-stop').disabled = false;

  resetState();
  addLogEntry('Iniciando execução...', 'info');

  // Iniciar demo no backend
  try {
    const response = await fetch('/api/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demo: currentDemo }),
    });

    if (!response.ok) {
      const error = await response.json();
      addLogEntry('Erro ao iniciar: ' + (error.detail || 'Erro desconhecido'), 'danger');
      document.getElementById('btn-start').disabled = false;
      document.getElementById('btn-stop').disabled = true;
      return;
    }
  } catch (err) {
    addLogEntry('Erro de conexão: ' + err.message, 'danger');
    document.getElementById('btn-start').disabled = false;
    document.getElementById('btn-stop').disabled = true;
    return;
  }

  // Conectar ao stream SSE
  eventSource = new EventSource('/api/events');

  eventSource.onmessage = function(e) {
    try {
      const event = JSON.parse(e.data);
      handleEvent(event);
    } catch (err) {
      console.error('Erro ao processar evento:', err, e.data);
    }
  };

  eventSource.onerror = function() {
    // Conexão SSE fechada (normal quando o demo termina)
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  };
}

async function stopDemo() {
  // Fechar SSE
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  // Pedir ao backend para parar
  try {
    await fetch('/api/stop', { method: 'POST' });
  } catch (err) {
    // Ignorar erros de conexão ao parar
  }

  document.getElementById('btn-stop').disabled = true;
  document.getElementById('btn-start').disabled = false;
  addLogEntry('Demo interrompido pelo usuário.', 'warning');
}

function backToMenu() {
  stopDemo();
  // Esconder overlay de deadlock se estiver visível
  document.getElementById('deadlock-overlay').classList.remove('active');
  showView('menu-view');
}

function hideDeadlockOverlay() {
  document.getElementById('deadlock-overlay').classList.remove('active');
}

// ============================================
// PROCESSAMENTO DE EVENTOS
// ============================================

function handleEvent(event) {
  switch (event.type) {
    case 'produce':
      handleProduce(event);
      break;

    case 'consume':
      handleConsume(event);
      break;

    case 'buffer_full':
      addLogEntry('⚠ Buffer CHEIO — Produtor bloqueado', 'warning');
      pulseEntity('producer-entity', 'warning');
      break;

    case 'buffer_empty':
      addLogEntry('⚠ Buffer VAZIO — Consumidor bloqueado', 'warning');
      break;

    case 'deadlock':
      showDeadlockOverlay(event.message);
      addLogEntry('🔥 DEADLOCK: ' + event.message, 'danger');
      break;

    case 'deadlock_timeout':
      showDeadlockOverlay(event.message);
      addLogEntry('🔥 DEADLOCK (timeout): ' + event.message, 'danger');
      break;

    case 'finished':
      addLogEntry('✅ Execução finalizada.', 'info');
      document.getElementById('btn-stop').disabled = true;
      document.getElementById('btn-start').disabled = false;
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      break;

    case 'race_result':
      handleRaceResult(event);
      break;

    case 'race_progress':
      handleRaceProgress(event);
      break;

    case 'race_loss':
      handleRaceLoss(event);
      break;

    case 'log':
      // Evento de log bruto — adicionar ao painel
      addLogEntry(stripAnsi(event.text), 'info');
      break;
  }
}

// --- Handlers Específicos ---

function handleProduce(event) {
  let slot;

  if (event.slot !== undefined) {
    // Formato C: slot explícito
    slot = event.slot;
  } else {
    // Formato Go: calcular a partir do ponteiro
    slot = inPointer;
  }

  bufferState[slot] = event.item;
  inPointer = (slot + 1) % BUFFER_SIZE;
  itemsProduced++;

  updateBufferUI();
  updatePointers();
  updateProgress();
  flashSlot(slot, 'flash-in');
  pulseEntity('producer-entity');
}

function handleConsume(event) {
  let slot;

  if (event.slot !== undefined) {
    // Formato C: slot explícito
    slot = event.slot;
  } else {
    // Formato Go: calcular a partir do ponteiro
    slot = outPointer;
  }

  bufferState[slot] = null;
  outPointer = (slot + 1) % BUFFER_SIZE;

  updateBufferUI();
  updatePointers();
  flashSlot(slot, 'flash-out');
  pulseEntity('consumer-entity');
}

function handleRaceResult(event) {
  const actualEl = document.getElementById('race-actual-val');
  actualEl.textContent = event.actual.toLocaleString('pt-BR');

  // Animar o número contando para cima
  const expectedEl = document.getElementById('race-expected-val');
  expectedEl.textContent = event.expected.toLocaleString('pt-BR');
}

function handleRaceProgress(event) {
  const actualEl = document.getElementById('race-actual-val');
  actualEl.textContent = event.actual.toLocaleString('pt-BR');
}

function handleRaceLoss(event) {
  const lossLabel = document.getElementById('loss-label');
  lossLabel.textContent = `Perda: ${event.percentage.toFixed(2)}%`;

  const lossFill = document.getElementById('loss-fill');
  lossFill.style.width = Math.min(event.percentage, 100) + '%';
}

// ============================================
// ATUALIZAÇÃO DA UI
// ============================================

function updateBufferUI() {
  const slots = document.querySelectorAll('.buffer-slot');
  slots.forEach((slot, i) => {
    const content = slot.querySelector('.slot-content');
    if (bufferState[i] !== null) {
      content.textContent = bufferState[i];
      slot.classList.remove('empty');
      slot.classList.add('filled');
    } else {
      content.textContent = '';
      slot.classList.remove('filled');
      slot.classList.add('empty');
    }
  });
}

function updatePointers() {
  document.getElementById('pointer-in').style.setProperty('--slot-index', inPointer);
  document.getElementById('pointer-out').style.setProperty('--slot-index', outPointer);
}

function updateProgress() {
  const pct = (itemsProduced / TOTAL_ITEMS) * 100;
  document.getElementById('progress-fill').style.width = Math.min(pct, 100) + '%';
  document.getElementById('progress-label').textContent = `${itemsProduced} / ${TOTAL_ITEMS} itens`;
}

// ============================================
// ANIMAÇÕES
// ============================================

function flashSlot(slotIndex, animClass) {
  const slot = document.querySelector(`.buffer-slot[data-index="${slotIndex}"]`);
  if (!slot) return;

  slot.classList.remove('flash-in', 'flash-out');
  // Forçar reflow para reiniciar a animação
  void slot.offsetWidth;
  slot.classList.add(animClass);

  setTimeout(() => slot.classList.remove(animClass), 400);
}

function pulseEntity(entityId) {
  const el = document.getElementById(entityId);
  if (!el) return;

  el.classList.remove('active');
  void el.offsetWidth;
  el.classList.add('active');

  setTimeout(() => el.classList.remove('active'), 500);
}

function showDeadlockOverlay(message) {
  const overlay = document.getElementById('deadlock-overlay');
  const msgEl = document.getElementById('deadlock-msg');
  msgEl.textContent = message || 'O programa travou — nenhuma thread consegue prosseguir.';
  overlay.classList.add('active');
  document.getElementById('btn-stop').disabled = true;
  document.getElementById('btn-start').disabled = false;
}

// ============================================
// PAINEL DE LOG
// ============================================

function addLogEntry(text, type) {
  const panel = document.getElementById('log-panel');
  const entry = document.createElement('div');
  entry.className = 'log-entry';

  // Timestamp
  const now = new Date();
  const timeStr = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  // Cor do ponto pelo tipo de evento
  let dotClass = 'dot-info';
  if (type === 'produce' || type === 'success') dotClass = 'dot-produce';
  else if (type === 'consume') dotClass = 'dot-consume';
  else if (type === 'warning') dotClass = 'dot-warning';
  else if (type === 'danger') dotClass = 'dot-danger';

  entry.innerHTML = `<span class="log-time">${timeStr}</span><span class="log-dot ${dotClass}"></span>${escapeHtml(text)}`;
  panel.appendChild(entry);

  // Auto-scroll para o final
  panel.scrollTop = panel.scrollHeight;

  // Limitar a 100 entradas no log
  while (panel.children.length > 100) {
    panel.removeChild(panel.firstChild);
  }
}

// ============================================
// UTILIDADES
// ============================================

function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, '');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function resetState() {
  bufferState = [null, null, null, null, null];
  inPointer = 0;
  outPointer = 0;
  itemsProduced = 0;

  updateBufferUI();
  updatePointers();
  updateProgress();

  // Limpar log
  document.getElementById('log-panel').innerHTML = '';

  // Reset race condition view
  document.getElementById('race-expected-val').textContent = '1.000.000.000';
  document.getElementById('race-actual-val').textContent = '0';
  document.getElementById('loss-label').textContent = 'Perda: —';
  document.getElementById('loss-fill').style.width = '0%';

  // Esconder overlay de deadlock
  document.getElementById('deadlock-overlay').classList.remove('active');
}

// Limpar SSE ao sair da página
window.addEventListener('beforeunload', () => {
  if (eventSource) {
    eventSource.close();
  }
});
