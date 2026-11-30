// Genera las páginas publicadas de la landing a partir de src/ y
// site.config.json. Los archivos generados se commitean: Vercel sirve
// landing/ tal cual, sin paso de build.
//
//   node scripts/build.mjs           regenera landing/*.html
//   node scripts/build.mjs --check   falla si algún generado está desactualizado
//
// og-leadera.png tiene los días de prueba horneados. Si cambia trialDays,
// después del build regenerarla desde landing/ (usa la página generada):
//   chrome --headless=new --hide-scrollbars --window-size=1200,630 --screenshot=og-leadera.png og-leadera.html

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = ['index.html', 'terminos.html', 'privacidad.html', 'eliminacion-de-datos.html', 'og-leadera.html'];

const config = JSON.parse(await readFile(join(ROOT, 'site.config.json'), 'utf8'));
const wa = (text) => `https://wa.me/${config.whatsapp.number}?text=${encodeURIComponent(text)}`;

const values = {
  TRIAL_DAYS: config.trialDays,
  SIGNUP_URL: config.signupUrl,
  LOGIN_URL: config.loginUrl,
  WHATSAPP_NUMBER: config.whatsapp.number,
  WHATSAPP_DISPLAY: config.whatsapp.display,
  WHATSAPP_URL_CONSULTA: wa(config.whatsapp.messages.consulta),
  WHATSAPP_URL_DEMO: wa(config.whatsapp.messages.demo),
  EMAIL: config.email,
  PRICE_SOLO: config.plans.solo,
  PRICE_AGENCIA_CHICA: config.plans.agenciaChica,
  PRICE_AGENCIA_GRANDE: config.plans.agenciaGrande,
  AVISO_RESUMEN_TITULO: config.avisos.resumen.titulo,
  AVISO_RESUMEN_CUERPO: config.avisos.resumen.cuerpo,
  AVISO_VISITA_TITULO: config.avisos.visita.titulo,
  AVISO_VISITA_CUERPO: config.avisos.visita.cuerpo,
  AVISO_POST_TITULO: config.avisos.post.titulo,
  AVISO_POST_CUERPO: config.avisos.post.cuerpo,
};

for (const [key, value] of Object.entries(values)) {
  if (value === undefined || value === null || value === '') throw new Error(`site.config.json: falta el valor de ${key}`);
}

// Pixel de Meta: con pixelId vacío no se publica nada de su código.
if (config.pixelId && !/^\d+$/.test(config.pixelId)) throw new Error('site.config.json: pixelId tiene que ser solo dígitos');
values.META_PIXEL = config.pixelId ? `  <script>
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
  fbq('init', '${config.pixelId}');
  fbq('track', 'PageView');
  </script>
  <noscript><img height="1" width="1" style="display:none" alt="" src="https://www.facebook.com/tr?id=${config.pixelId}&amp;ev=PageView&amp;noscript=1"></noscript>
` : '';

// ------------------------------------------------------------------
// Limpieza del HTML publicado (src/ queda comentado y legible).
// Conservadora y sin dependencias:
//   - markup: se van los comentarios <!-- --> (no hay condicionales).
//   - <style>: se van los comentarios y los espacios que no significan
//     nada (alrededor de { } ; , y después de ":"). No toca strings ni
//     los espacios dentro de calc() ni los que separan selectores.
//   - <script> inline (sin type o type=module): se van los comentarios
//     y la sangría; los saltos de línea quedan (ASI) y los template
//     literals se copian tal cual (adentro hay HTML).
//   - JSON-LD, scripts con src y el resto: intactos.
// ------------------------------------------------------------------
function minCss(css) {
  let out = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") {               // string: tal cual
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
      out += css.slice(i, j + 1); i = j;
    } else if (c === '/' && css[i + 1] === '*') { // comentario: afuera
      const j = css.indexOf('*/', i + 2);
      i = j < 0 ? css.length : j + 1;
      if (out && !/\s$/.test(out)) out += ' ';
    } else if (/\s/.test(c)) {                   // espacios: uno solo
      if (out && !/\s$/.test(out)) out += ' ';
    } else out += c;
  }
  // Sin strings con estos caracteres en el CSS de la landing, igual se
  // saltean los tramos entre comillas.
  return out.split(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/).map((t, k) => k % 2 ? t : t
    .replace(/\s*([{};,])\s*/g, '$1')
    .replace(/:\s+/g, ':')
    .replace(/;}/g, '}')).join('').trim();
}

function minJs(js) {
  let out = '', i = 0;
  const n = js.length;
  const prevSig = () => { const m = out.match(/(\S)\s*$/); return m ? m[1] : ''; };
  const prevWord = () => { const m = out.match(/([A-Za-z_$][\w$]*)\s*$/); return m ? m[1] : ''; };
  // Copia un string o template desde i (js[i] es la comilla); devuelve el índice final.
  function skipString(i) {
    const q = js[i]; let j = i + 1;
    while (j < n && js[j] !== q) {
      if (js[j] === '\\') { j += 2; continue; }
      if (q === '`' && js[j] === '$' && js[j + 1] === '{') { j = skipCode(j + 2); continue; }
      j++;
    }
    return j + 1;
  }
  // Recorre código dentro de ${ } hasta su } (para encontrar el fin del template).
  function skipCode(j) {
    let depth = 1;
    while (j < n) {
      const c = js[j];
      if (c === '"' || c === "'" || c === '`') { j = skipString(j); continue; }
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return j + 1;
      j++;
    }
    return j;
  }
  while (i < n) {
    const c = js[i], d = js[i + 1];
    if (c === '"' || c === "'" || c === '`') { const j = skipString(i); out += js.slice(i, j); i = j; continue; }
    if (c === '/' && d === '/') { while (i < n && js[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const j = js.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; if (!/\s$/.test(out)) out += ' '; continue; }
    if (c === '/') {
      const p = prevSig();
      const esRegex = p === '' || '(,=:[!&|?{};+-*%<>~^'.includes(p) || /^(return|typeof|case|in|of|do|else|void|new|delete|throw)$/.test(prevWord());
      if (esRegex) {
        let j = i + 1, clase = false;
        while (j < n && (clase || js[j] !== '/')) { if (js[j] === '\\') j++; else if (js[j] === '[') clase = true; else if (js[j] === ']') clase = false; j++; }
        j++; while (j < n && /[a-z]/i.test(js[j])) j++;
        out += js.slice(i, j); i = j; continue;
      }
    }
    if (c === '\n' || c === '\r') {               // fin de línea: sin espacios a los costados
      out = out.replace(/[ \t]+$/, '');
      if (out && !out.endsWith('\n')) out += '\n';
      i++; while (i < n && /\s/.test(js[i])) i++;
      continue;
    }
    out += c; i++;
  }
  return out.replace(/[ \t]+$/, '').trim();
}

function limpiar(html) {
  return html.split(/(<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>)/).map((parte, k) => {
    if (k % 2 === 0) {
      // markup: comentarios afuera; si el comentario ocupaba su propio renglón, el renglón también.
      return parte.replace(/\n[ \t]*<!--[\s\S]*?-->[ \t]*(?=\r?\n)/g, '').replace(/<!--[\s\S]*?-->/g, '');
    }
    const m = parte.match(/^(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2>)$/);
    const [, open, tag, body, close] = m;
    if (tag === 'style') return open + minCss(body) + close;
    const type = (open.match(/\btype=["']?([^"'\s>]+)/) || [])[1];
    if (/\bsrc=/.test(open) || (type && type !== 'module' && type !== 'text/javascript')) return parte;
    return open + minJs(body) + close;
  }).join('');
}

const check = process.argv.includes('--check');
const errors = [];

for (const page of PAGES) {
  // Con core.autocrlf los archivos pueden estar en CRLF: se trabaja en LF
  // y el --check compara sin mirar los finales de línea.
  const source = (await readFile(join(ROOT, 'src', page), 'utf8')).replace(/\r\n/g, '\n');
  const output = limpiar(source.replace(/\{\{([A-Z0-9_]+)\}\}/g, (marker, key) => (key in values ? String(values[key]) : marker)));
  const leftover = output.match(/\{\{[^{}]*\}\}/g);
  if (leftover) {
    errors.push(`${page}: marcadores sin reemplazar: ${[...new Set(leftover)].join(', ')}`);
    continue;
  }
  const target = join(ROOT, page);
  if (check) {
    const current = await readFile(target, 'utf8').catch(() => null);
    if (current === null || current.replace(/\r\n/g, '\n') !== output) errors.push(`${page}: desactualizado (correr node scripts/build.mjs)`);
  } else {
    await writeFile(target, output);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(check ? `OK: ${PAGES.length} páginas al día.` : `Generadas ${PAGES.length} páginas.`);
