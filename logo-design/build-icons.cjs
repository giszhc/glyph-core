const { readFileSync, writeFileSync } = require('fs');
const { Resvg } = require('@resvg/resvg-js');
const PNG2ICONS = require('png2icons');

const ROOT = 'F:/AI/WorkBuddy/字体转换/apps/desktop';
const BUILD = ROOT + '/build';
const ASSETS = ROOT + '/src/renderer/src/assets';

const svg = readFileSync(__dirname + '/concept-a-glyphgrid.svg', 'utf8');

function render(size) {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
  return r.render().asPng();
}

// 主图（1024）
const p1024 = render(1024);
writeFileSync(BUILD + '/icon.png', p1024);

// 矢量源（concept-a 本身已是 1024×1024）
writeFileSync(BUILD + '/icon.svg', svg);

// 应用内图标（512）
writeFileSync(ASSETS + '/app-icon.png', render(512));

// 托盘图标（256 / 512 @2x）
writeFileSync(BUILD + '/tray-icon.png', render(256));
writeFileSync(BUILD + '/tray-icon@2x.png', render(512));

// ICO / ICNS（从 1024 主图派生多尺寸；PNG 格式，双三次插值）
const ico = PNG2ICONS.createICO(p1024, PNG2ICONS.BICUBIC, 0, true, true);
writeFileSync(BUILD + '/icon.ico', ico);
const icns = PNG2ICONS.createICNS(p1024, PNG2ICONS.BICUBIC, 0);
writeFileSync(BUILD + '/icon.icns', icns);

console.log('icons written:');
console.log('  icon.png  icon.svg  icon.ico  icon.icns');
console.log('  tray-icon.png  tray-icon@2x.png');
console.log('  app-icon.png');
