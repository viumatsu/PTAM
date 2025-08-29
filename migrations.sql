
-- migrations/001_create_tables.sql
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  creci TEXT,
  cnaI TEXT,
  role TEXT DEFAULT 'avaliador',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE IF NOT EXISTS avaliacoes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  titulo TEXT,
  finalidade TEXT,
  data_vistoria DATE,
  data_documento DATE,
  validade_dias INTEGER,
  objetivo TEXT,
  finalidade_uso TEXT,
  categoria_ia TEXT,
  abreviaturas TEXT,
  competencia TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE IF NOT EXISTS imoveis (
  id SERIAL PRIMARY KEY,
  avaliacao_id INTEGER REFERENCES avaliacoes(id) ON DELETE CASCADE,
  cep TEXT,
  endereco TEXT,
  area_util NUMERIC,
  area_comum NUMERIC,
  area_total NUMERIC,
  matricula TEXT,
  iptu TEXT,
  proprietario TEXT,
  relatorio_vistoria TEXT,
  caracteristicas TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE IF NOT EXISTS referenciais (
  id SERIAL PRIMARY KEY,
  avaliacao_id INTEGER REFERENCES avaliacoes(id) ON DELETE CASCADE,
  descricao TEXT,
  endereco TEXT,
  metragem_total NUMERIC,
  valor NUMERIC,
  fonte TEXT,
  telefone TEXT,
  fatores TEXT,
  observacoes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE IF NOT EXISTS arquivos (
  id SERIAL PRIMARY KEY,
  avaliacao_id INTEGER REFERENCES avaliacoes(id) ON DELETE CASCADE,
  filename TEXT,
  url TEXT,
  mime TEXT,
  size INTEGER,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);
