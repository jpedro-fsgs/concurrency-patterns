"""
Ponto de entrada da aplicação.
Inicia o servidor uvicorn para servir a API e o frontend.
"""

import uvicorn

from web.api.app import app

if __name__ == "__main__":
    print("=" * 50)
    print("  Simulador de Concorrência")
    print("  Acesse: http://localhost:8000")
    print("=" * 50)
    uvicorn.run(app, host="0.0.0.0", port=8000)
