# Для запуска

```powershell
npm ci
if (-not (Test-Path .env)) {
    "POSTGRES_PORT=5433", "POSTGRES_PASSWORD=$(New-Guid)" | Set-Content .env -Encoding ascii
}
docker compose up -d --wait
npm start
```
