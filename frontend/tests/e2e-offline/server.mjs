// Serveur d'essai local : application construite, API fictive et packs fictifs.
// Écoute sur 127.0.0.1 seulement. Aucune donnée réelle.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const root = join(process.cwd(), '.offline-dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.wav': 'audio/wav', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const question = (index, text) => ({ index, category: 'vitesse', category_label: 'Essai', text,
  options: ['Réponse fictive un', 'Réponse fictive deux'], correct_answer: 'Réponse fictive deux', explanation: 'Explication fictive.' });
const questions = [question(0, 'Question fictive avec audio ?'), question(1, 'Question fictive sans audio ?')];

createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const json = (status, body) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)); };
  if (pathname === '/api/v1/auth/me') {
    // Le rôle vient du jeton fictif : en-tête.charge.essai
    const payload = JSON.parse(Buffer.from((request.headers.authorization ?? '..').split('.')[1] || 'e30', 'base64url').toString());
    return payload.role ? json(200, { id: 'u1', email: 'essai@example.test', full_name: 'Essai', role: payload.role, is_active: true }) : json(401, {});
  }
  if (pathname === '/api/v1/training/questions') return json(200, questions);
  if (pathname.startsWith('/api/')) return json(404, {});
  let file = normalize(join(root, pathname));
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
  const send = () => {
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(response);
  };
  // Fichiers audio ralentis : permet de couper le réseau en plein téléchargement.
  return extname(file) === '.wav' ? setTimeout(send, 250) : send();
}).listen(Number(process.argv[2]), '127.0.0.1');
