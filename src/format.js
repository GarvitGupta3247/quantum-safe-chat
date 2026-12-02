// Message formatting in the familiar chat style: *bold*, _italic_, ~strike~, `code` and ```block```.
//
// The text is only ever turned into HTML here, from escaped pieces and a fixed set of tags, so a
// message cannot inject markup however its markers are arranged. Formatting is display-only: the
// sender's exact text is what gets signed and encrypted.

const INLINE = { '*': 'b', _: 'i', '~': 's', '`': 'code' };
const MAX_DEPTH = 4;

const isWord = (char) => char !== undefined && /[\p{L}\p{N}]/u.test(char);
const isSpace = (char) => char === undefined || /\s/u.test(char);

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

// A marker opens when it follows a non-letter (or the start) and is followed by a non-space; it closes
// at the next same marker on that line that follows a non-space and is not followed by a letter. So
// snake_case_names and "5 * 3 * 2" stay plain, as they do in other chat apps.
function findClose(text, open, marker) {
  for (let j = open + 2; j < text.length; j += 1) {
    const char = text[j];
    if (char === '\n') return -1;
    if (char === marker && !isSpace(text[j - 1]) && !isWord(text[j + 1])) return j;
  }
  return -1;
}

export function parseFormatting(text, depth = 0) {
  const nodes = [];
  let plain = '';
  const flush = () => {
    if (plain) nodes.push({ type: 'text', value: plain });
    plain = '';
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (text.startsWith('```', i)) {
      const end = text.indexOf('```', i + 3);
      if (end > i + 3) {
        flush();
        nodes.push({ type: 'pre', value: text.slice(i + 3, end) });
        i = end + 3;
        continue;
      }
    }
    const type = INLINE[char];
    if (type && !isWord(text[i - 1]) && !isSpace(text[i + 1]) && text[i + 1] !== char) {
      const close = findClose(text, i, char);
      if (close !== -1) {
        flush();
        const inner = text.slice(i + 1, close);
        nodes.push(type === 'code' || depth >= MAX_DEPTH
          ? { type, marker: char, value: inner }
          : { type, marker: char, children: parseFormatting(inner, depth + 1) });
        i = close + 1;
        continue;
      }
    }
    plain += char;
    i += 1;
  }
  flush();
  return nodes;
}

const TAGS = { b: 'strong', i: 'em', s: 's', code: 'code' };

function renderNodes(nodes, showMarkers) {
  return nodes.map((node) => {
    if (node.type === 'text') return escapeHtml(node.value);
    if (node.type === 'pre') {
      const body = escapeHtml(node.value);
      return showMarkers
        ? `<span class="fmt-mark">\`\`\`</span><span class="fmt-code">${body}</span><span class="fmt-mark">\`\`\`</span>`
        : `<code class="fmt-pre">${escapeHtml(node.value.replace(/^\n/, '').replace(/\n$/, ''))}</code>`;
    }
    const inner = node.children ? renderNodes(node.children, showMarkers) : escapeHtml(node.value);
    if (!showMarkers) return `<${TAGS[node.type]}>${inner}</${TAGS[node.type]}>`;
    const mark = `<span class="fmt-mark">${escapeHtml(node.marker)}</span>`;
    return `${mark}<span class="fmt-${node.type}">${inner}</span>${mark}`;
  }).join('');
}

// For message bubbles: markers hidden, real tags.
export function formatMessageHtml(text) {
  return renderNodes(parseFormatting(String(text ?? '')), false);
}

// For the composer's backdrop: every character of the text stays, in order, so it lines up with the
// textarea drawn on top of it. A trailing newline gets a space so the empty last line has height.
export function formatEditorHtml(text) {
  const value = String(text ?? '');
  return renderNodes(parseFormatting(value), true) + (value.endsWith('\n') ? ' ' : '');
}
