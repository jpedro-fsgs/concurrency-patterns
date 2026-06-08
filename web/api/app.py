"""
Módulo principal da aplicação FastAPI.
Configura o app, registra o router de API e monta os arquivos estáticos.
"""

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import RedirectResponse
from pathlib import Path

from .routes import router

# Criar a aplicação FastAPI com metadados descritivos
app = FastAPI(
    title="Simulador de Concorrência",
    description="Visualização de padrões de concorrência em C e Go",
)

# Registrar as rotas da API
app.include_router(router)

# Diretório de arquivos estáticos (web/static/)
_STATIC_DIR = Path(__file__).parent.parent / "static"

# Montar arquivos estáticos apenas se o diretório existir
if _STATIC_DIR.is_dir():
    app.mount(
        "/static",
        StaticFiles(directory=_STATIC_DIR),
        name="static",
    )


@app.get("/")
async def root():
    """Redireciona a raiz para a página principal do frontend."""
    return RedirectResponse(url="/static/presentation.html")
