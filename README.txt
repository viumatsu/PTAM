
PTAM Backend Prototype
======================
Arquivos gerados:
- index.js         -> servidor Express com endpoints básicos e geração de PDF (Puppeteer)
- package.json
- Dockerfile
- docker-compose.yml
- migrations.sql   -> script para criar tabelas no Postgres
- .env.example

Como rodar localmente (sem docker):
1. Instale Node 18+ e Postgres.
2. Crie um banco e execute migrations.sql
3. Copie .env.example para .env e ajuste DATABASE_URL
4. npm install
5. npm run dev
6. Acesse http://localhost:4000/api/health

Com Docker:
1. docker-compose up --build
2. Aguarde o Postgres subir e execute migrations.sql (psql) ou conecte e rode o script.
3. A aplicação ficará disponível em http://localhost:4000
