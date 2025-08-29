
require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const { Pool } = require('pg');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const puppeteer = require('puppeteer');

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'troque_para_uma_chave_segura';
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: '5mb' }));
app.use(bodyParser.urlencoded({ extended: true }));

// storage local (multer)
const uploadDir = process.env.UPLOAD_DIR || './uploads';
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, `${uuidv4()}-${file.originalname}`)
});
const upload = multer({ storage });

// --- Helpers ---
function signToken(user) {
  return jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '12h' });
}
async function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'No token' });
  const token = auth.split(' ')[1];
  try {
    const data = jwt.verify(token, JWT_SECRET);
    req.user = data;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// --- Simple healthcheck
app.get('/api/health', (req, res) => res.json({ ok: true, now: new Date().toISOString() }));

// --- Auth endpoints (signup minimal / login) ---
app.post('/api/auth/signup', async (req, res) => {
  const { name, email, password, creci, cnaI } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  const hash = await bcrypt.hash(password, 10);
  const sql = `INSERT INTO users (name, email, password_hash, creci, cnaI) VALUES ($1,$2,$3,$4,$5) RETURNING id,email,name,creci`;
  try {
    const r = await pool.query(sql, [name, email, hash, creci, cnaI]);
    const user = r.rows[0];
    res.json({ user });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao criar usuário' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  try {
    const r = await pool.query('SELECT id, email, name, password_hash, role FROM users WHERE email=$1', [email]);
    if (!r.rowCount) return res.status(400).json({ error: 'Usuário não encontrado' });
    const u = r.rows[0];
    const ok = await bcrypt.compare(password, u.password_hash);
    if (!ok) return res.status(400).json({ error: 'Senha inválida' });
    const token = signToken(u);
    res.json({ token, user: { id: u.id, email: u.email, name: u.name } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro no login' });
  }
});

// --- Avaliacoes CRUD ---
app.post('/api/avaliacoes', authMiddleware, async (req, res) => {
  const body = req.body;
  const sql = `INSERT INTO avaliacoes (user_id, titulo, finalidade, data_vistoria, data_documento, validade_dias, objetivo, finalidade_uso, categoria_ia, abreviaturas, competencia)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`;
  const params = [req.user.id, body.titulo, body.finalidade, body.dataVistoria||null, body.dataDocumento||null, body.validadeDias||null, body.objetivo, body.finalidadeUso, body.categoriaIA, body.abreviaturas, body.competencia];
  try {
    const r = await pool.query(sql, params);
    res.json(r.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao criar avaliação' });
  }
});

app.get('/api/avaliacoes/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  try {
    const r1 = await pool.query('SELECT * FROM avaliacoes WHERE id=$1', [id]);
    if (!r1.rowCount) return res.status(404).json({ error: 'Not found' });
    const aval = r1.rows[0];
    const im = await pool.query('SELECT * FROM imoveis WHERE avaliacao_id=$1', [id]);
    const refs = await pool.query('SELECT * FROM referenciais WHERE avaliacao_id=$1 ORDER BY id', [id]);
    const arquivos = await pool.query('SELECT * FROM arquivos WHERE avaliacao_id=$1', [id]);
    res.json({ avaliacao: aval, imoveis: im.rows, referenciais: refs.rows, arquivos: arquivos.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar avaliação' });
  }
});

// basic update and delete endpoints (short implementations)
app.put('/api/avaliacoes/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const b = req.body;
  const sql = `UPDATE avaliacoes SET titulo=$1, finalidade=$2, data_vistoria=$3, data_documento=$4, validade_dias=$5, objetivo=$6, finalidade_uso=$7, categoria_ia=$8, abreviaturas=$9, competencia=$10, updated_at=now() WHERE id=$11 RETURNING *`;
  const params = [b.titulo, b.finalidade, b.dataVistoria||null, b.dataDocumento||null, b.validadeDias||null, b.objetivo, b.finalidadeUso, b.categoriaIA, b.abreviaturas, b.competencia, id];
  try {
    const r = await pool.query(sql, params);
    res.json(r.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao atualizar avaliação' });
  }
});

app.delete('/api/avaliacoes/:id', authMiddleware, async (req, res) => {
  const id = req.params.id;
  try {
    await pool.query('DELETE FROM avaliacoes WHERE id=$1', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao deletar' });
  }
});

// --- Imóvel (single per avaliação) ---
app.post('/api/avaliacoes/:id/imovel', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const b = req.body;
  try {
    await pool.query('DELETE FROM imoveis WHERE avaliacao_id=$1', [id]);
    const sql = `INSERT INTO imoveis (avaliacao_id, cep, endereco, area_util, area_comum, area_total, matricula, iptu, proprietario, relatorio_vistoria, caracteristicas)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`;
    const params = [id, b.cep, b.endereco, b.metragemUtil || null, b.metragemComum || null, b.metragemTotal || null, b.matricula, b.iptu, b.proprietario, b.relatorioVistoria, b.caracteristicas];
    const r = await pool.query(sql, params);
    res.json(r.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao salvar imóvel' });
  }
});

// --- Referenciais (bulk create/update) ---
app.post('/api/avaliacoes/:id/referenciais', authMiddleware, async (req, res) => {
  const id = req.params.id;
  const list = req.body; // array de referenciais
  try {
    await pool.query('DELETE FROM referenciais WHERE avaliacao_id=$1', [id]);
    const inserted = [];
    for (const r of list) {
      const q = `INSERT INTO referenciais (avaliacao_id, descricao, endereco, metragem_total, valor, fonte, telefone, fatores, observacoes) VALUES
        ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`;
      const pr = [id, r.descricao, r.endereco, r.metragemTotal || null, r.valor||null, r.fonte, r.telefone, r.fatores, r.observacoes];
      const rr = await pool.query(q, pr);
      inserted.push(rr.rows[0]);
    }
    res.json({ inserted });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro em referenciais' });
  }
});

// --- Upload files ---
app.post('/api/avaliacoes/:id/upload', authMiddleware, upload.single('file'), async (req, res) => {
  const id = req.params.id;
  try {
    const url = path.join('/', req.file.path);
    const sql = `INSERT INTO arquivos (avaliacao_id, filename, url, mime, size) VALUES ($1,$2,$3,$4,$5) RETURNING *`;
    const r = await pool.query(sql, [id, req.file.filename, url, req.file.mimetype, req.file.size]);
    res.json(r.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro no upload' });
  }
});

// --- Generate PDF endpoint ---
app.get('/api/avaliacoes/:id/pdf', authMiddleware, async (req, res) => {
  const id = req.params.id;
  try {
    const avalR = await pool.query('SELECT * FROM avaliacoes WHERE id=$1', [id]);
    if (!avalR.rowCount) return res.status(404).json({ error: 'Avaliação não encontrada' });
    const aval = avalR.rows[0];
    const imR = await pool.query('SELECT * FROM imoveis WHERE avaliacao_id=$1', [id]);
    const im = imR.rows[0] || {};
    const refR = await pool.query('SELECT * FROM referenciais WHERE avaliacao_id=$1 ORDER BY id', [id]);
    const refs = refR.rows;

    const html = renderRelatorioHTML({ avaliacao: aval, ia: im, refs, valorMedioRef: calcMedia(refs) });

    const browser = await puppeteer.launch({ args: ['--no-sandbox','--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '20mm', bottom: '20mm', left: '16mm', right: '16mm' } });
    await browser.close();

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="PTAM-${id}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao gerar PDF' });
  }
});

// --- util functions ---
function calcMedia(refs) {
  const nums = refs.map(r => Number(r.valor) || 0).filter(n=>n>0);
  if (!nums.length) return 0;
  return Math.round(nums.reduce((a,b)=>a+b,0)/nums.length);
}

function esc(s) { return (s||'').toString().replace(/[&<>]/g, m=> ({"&":"&amp;","<":"&lt;",">":"&gt;"}[m])); }
function nl2br(s){ return esc(s).replace(/\\n/g,'<br/>'); }

function renderRelatorioHTML({ avaliacao, ia, refs, valorMedioRef }) {
  const style = `
    <style>
      @font-face { font-family: 'GeorgiaLike'; src: local('Georgia'); }
      body { font-family: GeorgiaLike, serif; margin: 16px; color: #222; }
      .frame { border: 3px solid #d4af37; border-radius: 8px; padding: 16px; }
      h1{ font-size:18px; margin:0 0 4px 0; }
      .muted{ color:#666; font-size:12px; }
      .section{ margin-top:12px; }
      .two { display:flex; gap:12px; }
      .col{ flex:1 }
      table{ width:100%; border-collapse: collapse; margin-top:8px }
      th,td{ border-bottom:1px solid #eee; padding:6px; font-size:12px; text-align:left }
    </style>
  `;
  const rows = refs.map((r,i)=>`<tr>
    <td>${i+1}</td><td>${esc(r.descricao)}</td><td>${esc(r.endereco)}</td><td>${esc(r.metragem_total||r.metragem_total||'')}</td><td>R$ ${Number(r.valor||0).toLocaleString('pt-BR')}</td>
  </tr>`).join('');
  const areaTotal = Number(ia.area_total || ia.area_total || 0);
  const valorEstimado = (areaTotal && valorMedioRef) ? (areaTotal * Number(valorMedioRef||0)) : 0;
  return `<!doctype html><html><head><meta charset="utf-8">${style}</head><body>
    <div class="frame">
      <h1>Parecer Técnico de Avaliação de Mercado – PTAM</h1>
      <div class="muted">Data do documento: ${esc(String(avaliacao.data_documento||''))} • Finalidade: ${esc(avaliacao.finalidade||'')}</div>

      <div class="section"><strong>1. Dados da Avaliação</strong>
        <div class="two">
          <div class="col"><strong>Título:</strong> ${esc(avaliacao.titulo||'')}</div>
          <div class="col"><strong>Data vistoria:</strong> ${esc(String(avaliacao.data_vistoria||''))}</div>
        </div>
        <div style="margin-top:8px">${nl2br(avaliacao.competencia||'')}</div>
      </div>

      <div class="section"><strong>2. Imóvel Avaliando</strong>
        <div class="two">
          <div class="col"><strong>Endereço:</strong> ${esc(ia.endereco||'')}</div>
          <div class="col"><strong>CEP:</strong> ${esc(ia.cep||'')}</div>
        </div>
        <div style="margin-top:8px">${nl2br(ia.relatorio_vistoria||'')}</div>
      </div>

      <div class="section"><strong>3. Imóveis Referenciais</strong>
        <table><thead><tr><th>#</th><th>Descrição</th><th>Endereço</th><th>Área</th><th>Valor</th></tr></thead><tbody>${rows}</tbody></table>
        <div style="margin-top:8px"><strong>Média dos referenciais:</strong> R$ ${Number(valorMedioRef||0).toLocaleString('pt-BR')}</div>
      </div>

      <div class="section"><strong>4. Conclusão</strong>
        <div style="margin-top:6px">Valor estimado (método simples): R$ ${Number(valorEstimado||0).toLocaleString('pt-BR')}</div>
      </div>

    </div>
  </body></html>`;
}

app.listen(PORT, () => console.log(`PTAM API rodando na porta ${PORT}`));
