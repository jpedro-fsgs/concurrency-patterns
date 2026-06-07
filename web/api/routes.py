"""
Módulo de rotas da API FastAPI.
Define os endpoints para controlar os demos de concorrência
e transmitir seus eventos via Server-Sent Events (SSE).
"""

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .runner import runner, DEMOS

router = APIRouter(prefix="/api")


class StartRequest(BaseModel):
    """Corpo da requisição para iniciar um demo."""
    demo: str


# Metadados descritivos de cada demo para o frontend
DEMO_METADATA: dict[str, dict] = {
    "c_race": {
        "name": "Race Condition",
        "description": "Threads incrementam contador sem proteção",
        "language": "C",
        "category": "problema",
    },
    "c_deadlock": {
        "name": "Deadlock Silencioso",
        "description": "Produtor-Consumidor sem sinalização",
        "language": "C",
        "category": "problema",
    },
    "c_correct": {
        "name": "Solução com Mutex",
        "description": "Buffer circular com mutex e variáveis de condição",
        "language": "C",
        "category": "solução",
    },
    "go_deadlock": {
        "name": "Deadlock Detectado",
        "description": "Runtime detecta goroutines travadas",
        "language": "Go",
        "category": "problema",
    },
    "go_correct": {
        "name": "Solução com Canais",
        "description": "Buffer circular via passagem de mensagens",
        "language": "Go",
        "category": "solução",
    },
}


@router.post("/start")
async def start_demo(request: StartRequest):
    """
    Inicia a execução de um demo de concorrência.
    Valida se o nome do demo existe e se não há outro em execução.
    """
    if request.demo not in DEMOS:
        raise HTTPException(
            status_code=400,
            detail=f"Demo '{request.demo}' não encontrado. "
                   f"Disponíveis: {list(DEMOS.keys())}",
        )

    if runner.is_running:
        raise HTTPException(
            status_code=409,
            detail="Já existe um demo em execução. Pare-o antes de iniciar outro.",
        )

    try:
        await runner.start(request.demo)
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))

    return {"status": "started", "demo": request.demo}


@router.post("/stop")
async def stop_demo():
    """Para o demo em execução, se houver."""
    await runner.stop()
    return {"status": "stopped"}


@router.get("/events")
async def event_stream():
    """
    Endpoint SSE que transmite eventos do demo em execução.
    O cliente se conecta aqui após iniciar um demo para receber
    atualizações em tempo real.
    """
    if not runner.is_running:
        raise HTTPException(
            status_code=400,
            detail="Nenhum demo em execução. Inicie um demo primeiro.",
        )

    return StreamingResponse(
        runner.event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )


@router.get("/demos")
async def list_demos():
    """
    Retorna a lista de demos disponíveis com seus metadados
    (nome, descrição, linguagem, categoria).
    """
    demos = []
    for demo_id, metadata in DEMO_METADATA.items():
        demos.append({
            "id": demo_id,
            **metadata,
        })
    return {"demos": demos}
