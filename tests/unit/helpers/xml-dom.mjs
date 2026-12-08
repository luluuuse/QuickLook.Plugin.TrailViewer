// Shared lightweight XML DOMParser + browser globals shim for Node unit/golden/PBT tests.
// Supports the DOM surface used by viewer/gpx.js, viewer/kml.js, and viewer/tcx.js.

export function installTestGlobals() {
  if (!globalThis.navigator) {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { languages: ['en-US'], language: 'en-US' },
    });
  }
  if (!globalThis.localStorage) {
    globalThis.localStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
  }
  if (!globalThis.DOMParser) {
    globalThis.DOMParser = MockDOMParser;
  }
}

function decodeXmlEntities(text) {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseAttributes(raw) {
  const attrs = new Map();
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(raw))) {
    attrs.set(match[1], decodeXmlEntities(match[2] ?? match[3] ?? ''));
  }
  return attrs;
}

function createTextNode(value) {
  return {
    nodeType: 3,
    textContent: value,
  };
}

function createXmlElement(tagName, attrs) {
  const colon = tagName.indexOf(':');
  return {
    nodeType: 1,
    tagName,
    localName: colon >= 0 ? tagName.slice(colon + 1) : tagName,
    attrs,
    children: [],
    childNodes: [],
    textParts: [],
    get id() {
      return this.attrs.get('id') || '';
    },
    get textContent() {
      return this.textParts.join('');
    },
    hasAttribute(name) {
      return this.attrs.has(name);
    },
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    },
    getElementsByTagName(name) {
      const matches = [];
      const visit = (node) => {
        for (const child of node.children) {
          if (name === '*' || child.tagName === name || child.localName === name) matches.push(child);
          visit(child);
        }
      };
      visit(this);
      return matches;
    },
    querySelector(selector) {
      if (selector !== 'div') return null;
      return this.getElementsByTagName('div')[0] || null;
    },
  };
}

export function parseXmlString(xmlText) {
  const text = String(xmlText || '');
  const rootWrapper = createXmlElement('#document', new Map());
  rootWrapper.nodeType = 9;
  const stack = [rootWrapper];
  let index = 0;
  let malformed = null;

  while (index < text.length) {
    const lt = text.indexOf('<', index);
    if (lt < 0) {
      const trailing = text.slice(index);
      if (trailing.trim() && stack.length > 1) {
        const decoded = decodeXmlEntities(trailing);
        stack[stack.length - 1].childNodes.push(createTextNode(decoded));
        for (const node of stack.slice(1)) node.textParts.push(decoded);
      }
      break;
    }
    if (lt > index) {
      const chunk = text.slice(index, lt);
      if (stack.length > 1) {
        const decoded = decodeXmlEntities(chunk);
        stack[stack.length - 1].childNodes.push(createTextNode(decoded));
        for (const node of stack.slice(1)) node.textParts.push(decoded);
      }
    }
    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2);
      if (end < 0) { malformed = 'unterminated processing instruction'; break; }
      index = end + 2;
      continue;
    }
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end < 0) { malformed = 'unterminated comment'; break; }
      index = end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end < 0) { malformed = 'unterminated CDATA'; break; }
      const cdata = text.slice(lt + 9, end);
      if (stack.length > 1) {
        stack[stack.length - 1].childNodes.push(createTextNode(cdata));
        for (const node of stack.slice(1)) node.textParts.push(cdata);
      }
      index = end + 3;
      continue;
    }
    if (text.startsWith('<!DOCTYPE', lt) || text.startsWith('<!doctype', lt)) {
      const end = text.indexOf('>', lt + 9);
      if (end < 0) { malformed = 'unterminated DOCTYPE'; break; }
      index = end + 1;
      continue;
    }
    const gt = text.indexOf('>', lt + 1);
    if (gt < 0) { malformed = 'unclosed tag'; break; }
    const rawTag = text.slice(lt + 1, gt).trim();
    if (!rawTag) { malformed = 'empty tag'; break; }
    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim();
      const top = stack.pop();
      if (!top || top.tagName !== closeName) {
        malformed = `mismatched closing tag </${closeName}>`;
        break;
      }
    } else {
      const selfClosing = rawTag.endsWith('/');
      const body = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
      const space = body.search(/\s/);
      const name = space < 0 ? body : body.slice(0, space);
      if (!/^[A-Za-z_][\w:.-]*$/.test(name)) {
        malformed = `invalid tag name <${name}>`;
        break;
      }
      const attrs = space < 0 ? new Map() : parseAttributes(body.slice(space + 1));
      const el = createXmlElement(name, attrs);
      const parent = stack[stack.length - 1];
      parent.children.push(el);
      parent.childNodes.push(el);
      if (!selfClosing) stack.push(el);
    }
    index = gt + 1;
  }

  if (stack.length !== 1 || rootWrapper.children.length !== 1) {
    malformed = malformed || 'unexpected end of document';
  }
  if (malformed) {
    const errDoc = createXmlElement('#document', new Map());
    const parsererror = createXmlElement('parsererror', new Map());
    const div = createXmlElement('div', new Map());
    div.textParts.push(malformed);
    parsererror.children.push(div);
    parsererror.childNodes.push(div);
    parsererror.textParts.push(malformed);
    errDoc.children.push(parsererror);
    errDoc.childNodes.push(parsererror);
    return {
      documentElement: parsererror,
      getElementsByTagName: (tag) => (tag === 'parsererror' ? [parsererror] : errDoc.getElementsByTagName(tag)),
    };
  }
  const documentElement = rootWrapper.children[0];
  return {
    documentElement,
    getElementsByTagName: (tag) => rootWrapper.getElementsByTagName(tag),
  };
}

export class MockDOMParser {
  parseFromString(text) {
    return parseXmlString(text);
  }
}
