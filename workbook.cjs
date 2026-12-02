const { unzipSync, strFromU8 } = require('fflate');
const { Parser } = require('saxen');
const { posix } = require('node:path');

function tags(xml, name, handle) {
  const parser = new Parser();
  parser.on('openTag', (tag, attrs) => {
    if (tag.split(':').at(-1) === name) handle(attrs());
  });
  parser.parse(xml);
}

function hyperlinkSheets(buffer, sheets) {
  const files = unzipSync(buffer, { filter: file => file.originalSize <= 40 * 1024 * 1024 });
  const xml = path => files[path] ? strFromU8(files[path]) : '';
  const links = new Map();
  tags(xml('xl/_rels/workbook.xml.rels'), 'Relationship', attrs => {
    if (attrs.Id && attrs.Target) links.set(attrs.Id, attrs.Target);
  });
  const paths = new Map();
  tags(xml('xl/workbook.xml'), 'sheet', attrs => {
    const path = links.get(attrs['r:id']);
    if (attrs.name && path) paths.set(attrs.name, posix.normalize(path.startsWith('/') ? path.slice(1) : 'xl/' + path));
  });

  for (const sheet of sheets) {
    const path = paths.get(sheet.sheet);
    if (!path || !xml(path)) continue;
    const relationPath = posix.join(posix.dirname(path), '_rels', posix.basename(path) + '.rels');
    const targets = new Map();
    if (xml(relationPath)) tags(xml(relationPath), 'Relationship', attrs => {
      if (attrs.TargetMode === 'External' && attrs.Id && /^https?:\/\//i.test(attrs.Target || '')) {
        targets.set(attrs.Id, attrs.Target);
      }
    });
    const hyperlinks = {};
    tags(xml(path), 'hyperlink', attrs => {
      const match = (attrs.ref || '').match(/^([A-Z]+)([1-9]\d*)$/i);
      const target = targets.get(attrs['r:id']);
      if (!match || !target) return;
      let column = 0;
      for (const char of match[1].toUpperCase()) column = column * 26 + char.charCodeAt(0) - 64;
      const row = Number(match[2]) - 1;
      hyperlinks[row] ||= {};
      hyperlinks[row][column - 1] = target;
    });
    sheet.hyperlinks = hyperlinks;
  }
  return sheets;
}

module.exports = { hyperlinkSheets };
