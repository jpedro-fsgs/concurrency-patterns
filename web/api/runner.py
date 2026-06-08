"""
Módulo responsável por executar subprocessos de demos de concorrência
e interpretar a saída padrão em eventos estruturados para o frontend.
"""

import subprocess
import re
import os
import signal
import asyncio
from pathlib import Path
from typing import AsyncGenerator
import json

# Raiz do projeto (pai do diretório web/)
PROJECT_ROOT = Path(__file__).parent.parent.parent

# Mapeamento de demos disponíveis: nome → (comando, diretório de trabalho relativo)
DEMOS: dict[str, dict] = {
    "c_race": {
        "cmd": ["./race_condition"],
        "cwd": "c/",
    },
    "c_deadlock": {
        "cmd": ["./producer_consumer_deadlock"],
        "cwd": "c/",
    },
    "c_correct": {
        "cmd": ["./producer_consumer"],
        "cwd": "c/",
    },
    "go_deadlock": {
        "cmd": ["go", "run", "deadlock/deadlock.go"],
        "cwd": "go/",
    },
    "go_correct": {
        "cmd": ["go", "run", "correct/main.go"],
        "cwd": "go/",
    },
}

# Regex para remover códigos de escape ANSI da saída do terminal
_ANSI_ESCAPE_RE = re.compile(r"\033\[[0-9;]*m")

# Regexes para interpretar linhas de saída dos programas C
_RE_PRODUCE_C = re.compile(r"Produziu item (\d+) no índice (\d+)")
_RE_CONSUME_C = re.compile(
    r"CONSUMIDOR (\d+)\] Consumiu item (\d+) do índice (\d+)"
)
_RE_BUFFER_FULL_C = re.compile(r"Buffer CHEIO")
_RE_BUFFER_EMPTY_C = re.compile(r"CONSUMIDOR (\d+)\].*Buffer VAZIO")

# Regexes para interpretar linhas de saída dos programas Go
_RE_PRODUCE_GO = re.compile(r"Produziu item (\d+) \(Buffer atual: (\d+)/\d+\)")
_RE_CONSUME_GO = re.compile(
    r"CONSUMIDOR (\d+)\] Consumiu item (\d+) \(Buffer atual: (\d+)/\d+\)"
)
_RE_WAIT_SPACE = re.compile(r"Esperando espaço")
_RE_WAIT_ITEMS = re.compile(r"Esperando itens")

# Regexes para detecção de deadlock e race condition
_RE_DEADLOCK = re.compile(r"(fatal error|all goroutines are asleep - deadlock!)", re.IGNORECASE)
_RE_RACE_RESULT = re.compile(r"Valor final real obtido no contador:\s*(\d+)")
_RE_RACE_LOSS = re.compile(r"([\d.]+)%\s*de\s*perda")
_RE_RACE_PROGRESS = re.compile(r"Valor parcial real:\s*(\d+)")


class DemoRunner:
    """
    Gerencia a execução de um subprocesso de demo por vez,
    lendo sua saída e convertendo em eventos estruturados.
    """

    def __init__(self) -> None:
        self.process: subprocess.Popen | None = None
        self.is_running: bool = False

    async def start(self, demo_name: str) -> None:
        """
        Inicia um demo pelo nome. Compila os programas C se necessário
        (executa `make` no diretório c/) e então inicia o subprocesso.
        Lança RuntimeError se já houver um demo em execução.
        """
        if self.is_running:
            raise RuntimeError("Já existe um demo em execução. Pare-o antes de iniciar outro.")

        demo = DEMOS[demo_name]
        cmd = demo["cmd"]
        cwd = PROJECT_ROOT / demo["cwd"]

        # Compilar programas C antes de executar, se o demo for em C
        if demo_name.startswith("c_"):
            await self._compile_c(cwd)

        # Preparar variáveis de ambiente (adicionar Go ao PATH para demos Go)
        env = os.environ.copy()
        if demo_name.startswith("go_"):
            env["PATH"] = f"/usr/local/go/bin:{env.get('PATH', '')}"

        # Iniciar o subprocesso com stdout capturado linha a linha
        self.process = subprocess.Popen(
            cmd,
            cwd=str(cwd),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
            env=env,
            preexec_fn=os.setsid,  # Novo grupo de processo para SIGTERM limpo
        )
        self.is_running = True

    async def stop(self) -> None:
        """
        Para o subprocesso em execução. Envia SIGTERM primeiro,
        aguarda brevemente, e força SIGKILL se o processo não encerrar.
        """
        if self.process is None or not self.is_running:
            return

        try:
            # Enviar SIGTERM para o grupo de processos inteiro
            os.killpg(os.getpgid(self.process.pid), signal.SIGTERM)
            # Aguardar até 2 segundos para encerramento gracioso
            await asyncio.to_thread(self.process.wait, timeout=2)
        except (subprocess.TimeoutExpired, ProcessLookupError, OSError):
            try:
                # Forçar encerramento com SIGKILL
                os.killpg(os.getpgid(self.process.pid), signal.SIGKILL)
                await asyncio.to_thread(self.process.wait, timeout=1)
            except (ProcessLookupError, OSError):
                pass
        finally:
            self.is_running = False
            self.process = None

    async def event_stream(self) -> AsyncGenerator[str, None]:
        """
        Gerador assíncrono que lê a saída do subprocesso linha a linha
        e produz strings formatadas como Server-Sent Events (SSE).
        Implementa detecção de deadlock por timeout para o demo c_deadlock.
        """
        if self.process is None or self.process.stdout is None:
            return

        # Verificar se é o demo de deadlock em C (precisa de detecção por timeout)
        is_c_deadlock = False
        for name, demo in DEMOS.items():
            if (
                name == "c_deadlock"
                and self.process.args == demo["cmd"]
            ):
                is_c_deadlock = True
                break

        try:
            while self.is_running and self.process is not None:
                try:
                    # Ler próxima linha com timeout para detectar travamentos
                    timeout = 5.0 if is_c_deadlock else 30.0
                    line = await asyncio.wait_for(
                        asyncio.to_thread(self.process.stdout.readline),
                        timeout=timeout,
                    )
                except asyncio.TimeoutError:
                    if is_c_deadlock and self.is_running:
                        # Nenhuma saída por 5s no demo de deadlock → travou
                        event = {
                            "type": "deadlock_timeout",
                            "message": "Processo travou - nenhuma saída por 5 segundos",
                        }
                        yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
                        await self.stop()
                        break
                    continue

                # Linha vazia indica fim do stdout (processo encerrou)
                if not line:
                    break

                # Interpretar a linha e emitir eventos correspondentes
                events = self._parse_line(line)
                for event in events:
                    yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

        finally:
            # Evento final indicando que o demo terminou
            return_code = None
            if self.process is not None:
                return_code = self.process.poll()

            finished_event = {
                "type": "finished",
                "return_code": return_code,
            }
            yield f"data: {json.dumps(finished_event, ensure_ascii=False)}\n\n"
            self.is_running = False
            self.process = None

    def _parse_line(self, line: str) -> list[dict]:
        """
        Interpreta uma linha de saída e retorna uma lista de eventos estruturados.
        Sempre emite um evento 'log' com o texto limpo (sem códigos ANSI),
        além de eventos semânticos específicos quando o conteúdo é reconhecido.
        """
        events: list[dict] = []
        stripped = line.strip()

        # Remover códigos ANSI para o texto limpo do log
        clean_text = _ANSI_ESCAPE_RE.sub("", stripped)

        # Sempre emitir o evento de log com texto limpo
        if clean_text:
            events.append({"type": "log", "text": clean_text})

        # --- Produção (formato C) ---
        match = _RE_PRODUCE_C.search(clean_text)
        if match:
            events.append({
                "type": "produce",
                "item": int(match.group(1)),
                "slot": int(match.group(2)),
            })
            return events

        # --- Produção (formato Go) ---
        match = _RE_PRODUCE_GO.search(clean_text)
        if match:
            events.append({
                "type": "produce",
                "item": int(match.group(1)),
                "buffer_count": int(match.group(2)),
            })
            return events

        # --- Consumo (formato C) ---
        match = _RE_CONSUME_C.search(clean_text)
        if match:
            events.append({
                "type": "consume",
                "item": int(match.group(2)),
                "slot": int(match.group(3)),
                "consumer": int(match.group(1)),
            })
            return events

        # --- Consumo (formato Go) ---
        match = _RE_CONSUME_GO.search(clean_text)
        if match:
            events.append({
                "type": "consume",
                "item": int(match.group(2)),
                "consumer": int(match.group(1)),
                "buffer_count": int(match.group(3)),
            })
            return events

        # --- Buffer cheio (C) ---
        if _RE_BUFFER_FULL_C.search(clean_text):
            events.append({"type": "buffer_full"})
            return events

        # --- Buffer vazio (C) ---
        match = _RE_BUFFER_EMPTY_C.search(clean_text)
        if match:
            events.append({
                "type": "buffer_empty",
                "consumer": int(match.group(1)),
            })
            return events

        # --- Esperando espaço (Go) ---
        if _RE_WAIT_SPACE.search(clean_text):
            events.append({"type": "buffer_full"})
            return events

        # --- Esperando itens (Go) ---
        if _RE_WAIT_ITEMS.search(clean_text):
            events.append({"type": "buffer_empty"})
            return events

        # --- Deadlock detectado ---
        if _RE_DEADLOCK.search(clean_text):
            events.append({
                "type": "deadlock",
                "message": clean_text,
            })
            return events

        # --- Resultado de race condition ---
        match = _RE_RACE_RESULT.search(clean_text)
        if match:
            events.append({
                "type": "race_result",
                "expected": 1000000000,
                "actual": int(match.group(1)),
            })
            return events

        # --- Progresso de race condition ---
        match = _RE_RACE_PROGRESS.search(clean_text)
        if match:
            events.append({
                "type": "race_progress",
                "actual": int(match.group(1)),
            })
            return events

        # --- Perda por race condition ---
        match = _RE_RACE_LOSS.search(clean_text)
        if match:
            events.append({
                "type": "race_loss",
                "percentage": float(match.group(1)),
            })
            return events

        return events

    async def _compile_c(self, cwd: Path) -> None:
        """
        Compila os programas C executando `make` no diretório indicado.
        Lança RuntimeError se a compilação falhar.
        """
        proc = await asyncio.create_subprocess_exec(
            "make",
            cwd=str(cwd),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()

        if proc.returncode != 0:
            error_msg = stderr.decode().strip() or stdout.decode().strip()
            raise RuntimeError(f"Falha na compilação: {error_msg}")


# Instância singleton para uso global pela aplicação
runner = DemoRunner()
