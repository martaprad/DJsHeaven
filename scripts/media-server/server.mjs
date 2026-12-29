#!/usr/bin/env node
/**
 * DJsHeaven - Local External Audio Media Server (Zero Dependencies)
 *
 * Serves:
 *   GET /catalog.json  -> data/samples.catalog.json
 *   GET /samples/...   -> files inside AUDIO_STORAGE_DIR (gitignored)
 *   GET /health        -> JSON status check
 *
 * Includes proper CORS headers so the Angular frontend (localhost:4200)
 * can fetch audio files via fetch() and decode them with Web Audio API.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

/** Minimal .env loader (no external dependencies). */
function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDotEnv(path.join(REPO_ROOT, '.env'));

const PORT = Number(process.env.AUDIO_SERVER_PORT || 4100);
const CORS_ORIGIN = process.env.AUDIO_CORS_ORIGIN || 'http://localhost:4200';
const STORAGE_DIR = path.resolve(
  REPO_ROOT,
  process.env.AUDIO_STORAGE_DIR || './local-audio-storage'
);
const CATALOG_PATH = path.join(REPO_ROOT, 'data', 'samples.catalog.json');

const MIME_TYPES = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.json': 'application/json; charset=utf-8',
};

function applyCorsHeaders(req, res) {
  const requestOrigin = req.headers.origin;
  const allowOrigin =
    CORS_ORIGIN === '*'
      ? '*'
      : requestOrigin && CORS_ORIGIN.split(',').map((o) => o.trim()).includes(requestOrigin)
        ? requestOrigin
        : CORS_ORIGIN.split(',')[0].trim();

  res.setHeader('Access-Control-Allow-Origin', allowOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  res.setHeader('Vary', 'Origin');
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function serveFile(req, res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendJson(res, 404, { error: 'Archivo de audio no encontrado', path: path.basename(filePath) });
    return;
  }

  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  if (pathname === '/health') {
    sendJson(res, 200, {
      status: 'ok',
      storageDir: STORAGE_DIR,
      catalogExists: fs.existsSync(CATALOG_PATH),
    });
    return;
  }

  if (pathname === '/catalog.json') {
    serveFile(req, res, CATALOG_PATH);
    return;
  }

  if (pathname.startsWith('/samples/')) {
    const relativePath = pathname.replace(/^\/+/, '');
    const targetPath = path.resolve(STORAGE_DIR, relativePath);

    // Prevent path traversal outside STORAGE_DIR
    if (!targetPath.startsWith(STORAGE_DIR)) {
      sendJson(res, 403, { error: 'Acceso denegado' });
      return;
    }

    serveFile(req, res, targetPath);
    return;
  }

  sendJson(res, 404, {
    error: 'Ruta no encontrada',
    endpoints: ['/health', '/catalog.json', '/samples/<category>/<file>.wav'],
  });
});

server.listen(PORT, () => {
  console.log(`[DJsHeaven Media Server] Escuchando en http://localhost:${PORT}`);
  console.log(`[DJsHeaven Media Server] Catálogo: ${CATALOG_PATH}`);
  console.log(`[DJsHeaven Media Server] Almacenamiento local: ${STORAGE_DIR}`);
  console.log(`[DJsHeaven Media Server] CORS permitido: ${CORS_ORIGIN}`);
});
