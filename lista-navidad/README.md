# Lista de Regalos de Navidad

Aplicación web colaborativa y sencilla para que varias personas escriban, editen, borren y vean sus deseos de Navidad en tiempo real.

## Características
- **Acceso directo por enlace** (sin contraseñas ni registros).
- **Colaboración en tiempo real**: cuando alguien agrega, edita o borra un regalo, los demás lo ven al instante.
- **Sencilla y clara**: nombre de la persona, regalo y notas opcionales (los enlaces dentro de las notas se vuelven clicables).
- **Filtros por persona y buscador** para encontrar rápido los deseos de cada quien.
- **Sin dependencias externas**: funciona solo con Python 3 y guarda los datos en una base de datos local `gifts.db` (SQLite).

## Cómo ejecutarla en tu computadora

```bash
python server.py
```

Luego abre en tu navegador:
- En tu computadora: `http://localhost:8000`
- Desde celulares en el mismo Wi-Fi: `http://<TU_IP_LOCAL>:8000`

## Cómo compartirla por internet (link público)

Para que tu familia o amigos entren desde cualquier lugar (fuera de tu Wi-Fi), puedes subir esta carpeta a cualquier servicio gratuito que soporte Python, por ejemplo:

1. **Render.com** (Web Service):
   - Start Command: `python server.py`
   - La app detecta automáticamente la variable `PORT`.
2. **Railway.app**:
   - Sube el proyecto y configura Start Command: `python server.py`.
3. **Túnel rápido temporal** (si solo quieres compartirla mientras tu PC está encendida):
   - Con Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:8000`) o `ngrok http 8000`.
