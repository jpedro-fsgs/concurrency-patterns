/**
 * Apresentação Reveal.js — Lógica de Demos Embutidas
 * Gerencia reveal.js, SSE, e animações de buffer/race dentro dos slides.
 */

// ============================================
// ESTADO GLOBAL
// ============================================

let currentDemoName = null;
let currentContainer = null;
let eventSource = null;
let bufferState = [null, null, null, null, null];
let inPointer = 0;
let outPointer = 0;
let itemsProduced = 0;
const TOTAL_ITEMS = 15;
const BUFFER_SIZE = 5;

// ============================================
// INICIALIZAÇÃO DO REVEAL.JS
// ============================================

Reveal.initialize({
  hash: true,
  slideNumber: 'c/t',
  transition: 'slide',
  backgroundTransition: 'fade',
  plugins: [RevealHighlight],
  overview: true,
  touch: true,
  center: true,
  width: 1280,
  height: 850,
  margin: 0.1,
});

// Auto-stop ao trocar de slide
Reveal.on('slidechanged', (event) => {
  if (currentDemoName) {
    presStopDemoInternal();
  }
});

// ============================================
// CONTROLE DE DEMOS
// ============================================

async function presStartDemo(btn) {
  const container = btn.closest('.pres-demo');
  const demoName = container.dataset.demo;

  if (currentDemoName) {
    await presStopDemoInternal();
  }

  currentDemoName = demoName;
  currentContainer = container;

  // Reset state
  presResetState(container, demoName);

  // Update buttons
  const startBtn = container.querySelector('.pres-btn-start');
  const stopBtn = container.querySelector('.pres-btn-stop');
  startBtn.disabled = true;
  stopBtn.disabled = false;

  presAddLog(container, 'Iniciando execução...', 'info');

  // Start demo on backend
  try {
    const response = await fetch('/api/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demo: demoName }),
    });

    if (!response.ok) {
      const error = await response.json();
      presAddLog(container, 'Erro: ' + (error.detail || 'Desconhecido'), 'danger');
      startBtn.disabled = false;
      stopBtn.disabled = true;
      currentDemoName = null;
      currentContainer = null;
      return;
    }
  } catch (err) {
    presAddLog(container, 'Erro de conexão: ' + err.message, 'danger');
    startBtn.disabled = false;
    stopBtn.disabled = true;
    currentDemoName = null;
    currentContainer = null;
    return;
  }

  // Connect SSE
  eventSource = new EventSource('/api/events');

  eventSource.onmessage = function (e) {
    try {
      const event = JSON.parse(e.data);
      presHandleEvent(event);
    } catch (err) {
      console.error('Erro ao processar evento:', err, e.data);
    }
  };

  eventSource.onerror = function () {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  };
}

async function presStopDemo(btn) {
  await presStopDemoInternal();
}

async function presStopDemoInternal() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  try {
    await fetch('/api/stop', { method: 'POST' });
  } catch (err) {
    // Ignore
  }

  if (currentContainer) {
    const startBtn = currentContainer.querySelector('.pres-btn-start');
    const stopBtn = currentContainer.querySelector('.pres-btn-stop');
    if (stopBtn) stopBtn.disabled = true;
    if (startBtn) startBtn.disabled = false;
    presAddLog(currentContainer, 'Demo parado.', 'warning');
  }

  currentDemoName = null;
  currentContainer = null;
}

function presHideDeadlock(btn) {
  const overlay = btn.closest('.pres-deadlock-overlay');
  if (overlay) overlay.classList.remove('active');
}

// ============================================
// PROCESSAMENTO DE EVENTOS
// ============================================

function presHandleEvent(event) {
  if (!currentContainer) return;

  switch (event.type) {
    case 'produce':
      presHandleProduce(event);
      break;
    case 'consume':
      presHandleConsume(event);
      break;
    case 'buffer_full':
      presAddLog(currentContainer, '⚠ Buffer CHEIO — Produtor bloqueado', 'warning');
      presPulseEntity(currentContainer, 'producer');
      break;
    case 'buffer_empty':
      presAddLog(currentContainer, '⚠ Buffer VAZIO — Consumidor bloqueado', 'warning');
      break;
    case 'deadlock':
    case 'deadlock_timeout':
      presShowDeadlock(currentContainer, event.message);
      presAddLog(currentContainer, '🔥 DEADLOCK: ' + event.message, 'danger');
      break;
    case 'finished':
      presAddLog(currentContainer, '✅ Execução finalizada.', 'info');
      if (currentContainer) {
        const stopBtn = currentContainer.querySelector('.pres-btn-stop');
        const startBtn = currentContainer.querySelector('.pres-btn-start');
        if (stopBtn) stopBtn.disabled = true;
        if (startBtn) startBtn.disabled = false;
      }
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      currentDemoName = null;
      currentContainer = null;
      break;
    case 'race_result':
      presHandleRaceResult(event);
      break;
    case 'race_progress':
      presHandleRaceProgress(event);
      break;
    case 'race_loss':
      presHandleRaceLoss(event);
      break;
    case 'log':
      presAddLog(currentContainer, stripAnsi(event.text), 'info');
      break;
  }
}

// --- Handlers ---

function presHandleProduce(event) {
  if (!currentContainer) return;

  let slot;
  if (event.slot !== undefined) {
    slot = event.slot;
  } else {
    slot = inPointer;
  }

  bufferState[slot] = event.item;
  inPointer = (slot + 1) % BUFFER_SIZE;
  itemsProduced++;

  presUpdateBuffer(currentContainer);
  presUpdatePointers(currentContainer);
  presUpdateProgress(currentContainer);
  presFlashSlot(currentContainer, slot, 'flash-in');
  presPulseEntity(currentContainer, 'producer');
}

function presHandleConsume(event) {
  if (!currentContainer) return;

  let slot;
  if (event.slot !== undefined) {
    slot = event.slot;
  } else {
    slot = outPointer;
  }

  bufferState[slot] = null;
  outPointer = (slot + 1) % BUFFER_SIZE;

  presUpdateBuffer(currentContainer);
  presUpdatePointers(currentContainer);
  presFlashSlot(currentContainer, slot, 'flash-out');
  presPulseEntity(currentContainer, 'consumer');
}

function presHandleRaceResult(event) {
  if (!currentContainer) return;
  const el = currentContainer.querySelector('.actual-val');
  if (el) el.textContent = event.actual.toLocaleString('pt-BR');
  const expected = currentContainer.querySelector('.expected-val');
  if (expected) expected.textContent = event.expected.toLocaleString('pt-BR');
}

function presHandleRaceProgress(event) {
  if (!currentContainer) return;
  const el = currentContainer.querySelector('.actual-val');
  if (el) el.textContent = event.actual.toLocaleString('pt-BR');
}

function presHandleRaceLoss(event) {
  if (!currentContainer) return;
  const label = currentContainer.querySelector('.pres-demo-loss-label');
  if (label) label.textContent = `Perda: ${event.percentage.toFixed(2)}%`;
  const fill = currentContainer.querySelector('.loss-fill');
  if (fill) fill.style.width = Math.min(event.percentage, 100) + '%';
}

// ============================================
// ATUALIZAÇÃO DA UI (scoped ao container)
// ============================================

function presUpdateBuffer(container) {
  const slots = container.querySelectorAll('.pres-demo-slot');
  slots.forEach((slot, i) => {
    const content = slot.querySelector('.sc');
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

function presUpdatePointers(container) {
  const ptrIn = container.querySelector('.pres-demo-ptr.in');
  const ptrOut = container.querySelector('.pres-demo-ptr.out');
  if (ptrIn) ptrIn.style.setProperty('--si', inPointer);
  if (ptrOut) ptrOut.style.setProperty('--si', outPointer);
}

function presUpdateProgress(container) {
  const pct = (itemsProduced / TOTAL_ITEMS) * 100;
  const fill = container.querySelector('.pres-demo-pfill:not(.loss-fill)');
  if (fill) fill.style.width = Math.min(pct, 100) + '%';
  const label = container.querySelector('.pres-demo-progress-label');
  if (label) label.textContent = `${itemsProduced} / ${TOTAL_ITEMS} itens`;
}

function presFlashSlot(container, slotIndex, animClass) {
  const slot = container.querySelector(`.pres-demo-slot[data-idx="${slotIndex}"]`);
  if (!slot) return;
  slot.classList.remove('flash-in', 'flash-out');
  void slot.offsetWidth;
  slot.classList.add(animClass);
  setTimeout(() => slot.classList.remove(animClass), 400);
}

function presPulseEntity(container, type) {
  const el = container.querySelector(`.pres-demo-entity.${type}`);
  if (!el) return;
  el.classList.remove('pulse');
  void el.offsetWidth;
  el.classList.add('pulse');
  setTimeout(() => el.classList.remove('pulse'), 500);
}

function presShowDeadlock(container, message) {
  const overlay = container.querySelector('.pres-deadlock-overlay');
  if (!overlay) return;
  const msg = overlay.querySelector('.pres-deadlock-msg');
  if (msg) msg.textContent = message || 'O programa travou — nenhuma thread consegue prosseguir.';
  overlay.classList.add('active');

  const stopBtn = container.querySelector('.pres-btn-stop');
  const startBtn = container.querySelector('.pres-btn-start');
  if (stopBtn) stopBtn.disabled = true;
  if (startBtn) startBtn.disabled = false;
}

// ============================================
// LOG (scoped ao container)
// ============================================

function presAddLog(container, text, type) {
  const panel = container.querySelector('.pres-demo-log');
  if (!panel) return;

  const entry = document.createElement('div');
  entry.className = 'log-entry';

  const now = new Date();
  const timeStr = now.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  let dotClass = 'dot-info';
  if (type === 'produce' || type === 'success') dotClass = 'dot-produce';
  else if (type === 'consume') dotClass = 'dot-consume';
  else if (type === 'warning') dotClass = 'dot-warning';
  else if (type === 'danger') dotClass = 'dot-danger';

  entry.innerHTML = `<span class="log-time">${timeStr}</span><span class="log-dot ${dotClass}"></span>${escapeHtml(text)}`;
  panel.appendChild(entry);
  panel.scrollTop = panel.scrollHeight;

  while (panel.children.length > 80) {
    panel.removeChild(panel.firstChild);
  }
}

// ============================================
// RESET (scoped ao container)
// ============================================

function presResetState(container, demoName) {
  bufferState = [null, null, null, null, null];
  inPointer = 0;
  outPointer = 0;
  itemsProduced = 0;

  // Reset buffer UI if present
  presUpdateBuffer(container);
  presUpdatePointers(container);

  // Reset progress
  const fill = container.querySelector('.pres-demo-pfill:not(.loss-fill)');
  if (fill) fill.style.width = '0%';
  const label = container.querySelector('.pres-demo-progress-label');
  if (label) label.textContent = '0 / 15 itens';

  // Reset race UI
  const expectedVal = container.querySelector('.expected-val');
  if (expectedVal) expectedVal.textContent = '1.000.000.000';
  const actualVal = container.querySelector('.actual-val');
  if (actualVal) actualVal.textContent = '???';
  const lossLabel = container.querySelector('.pres-demo-loss-label');
  if (lossLabel) lossLabel.textContent = 'Perda: —';
  const lossFill = container.querySelector('.loss-fill');
  if (lossFill) lossFill.style.width = '0%';

  // Clear log
  const logPanel = container.querySelector('.pres-demo-log');
  if (logPanel) logPanel.innerHTML = '';

  // Hide deadlock overlay
  const deadlockOverlay = container.querySelector('.pres-deadlock-overlay');
  if (deadlockOverlay) deadlockOverlay.classList.remove('active');
}

// ============================================
// UTILITÁRIOS
// ============================================

function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, '');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
  if (eventSource) {
    eventSource.close();
  }
});
