import { icons } from '@scarlab-icons/icons'

// Собирает SVG-спрайт из @scarlab-icons/icons на этапе сборки
// и вставляет его в index.html вместо <!-- scarlab-sprite -->.
// В бандл попадают только перечисленные иконки, а в коде они
// по-прежнему подключаются через <use href="#i-<id>"/>.
//
// id в спрайте → [имя в scarlab, стиль: base | outline | ghost | solid]
export const ICONS = {
  film: ['film', 'outline'],
  settings: ['sliders-horizontal', 'outline'],
  upload: ['upload', 'base'],
  spark: ['sparkles', 'outline'],
  play: ['play-lg', 'solid'],
  pause: ['pause-lg', 'solid'],
  loop: ['replace', 'base'],
  reverse: ['arrow-turn-left', 'base'],
  bounce: ['switch-horizontal', 'base'],
  gauge: ['gauge', 'outline'],
  minus: ['minus-lg', 'base'],
  plus: ['plus-lg', 'base'],
  resize: ['expand', 'base'],
  palette: ['palette', 'outline'],
  download: ['download', 'base'],
  code: ['code', 'base'],
  eye: ['eye', 'outline'],
  eyeoff: ['eye-off', 'outline'],
  left: ['chevron-left-lg', 'base'],
  right: ['chevron-right-lg', 'base'],
  x: ['x-lg', 'base'],
  clock: ['clock', 'outline'],
  file: ['document', 'outline'],
  layers: ['layers', 'outline'],
  trash: ['trash', 'outline'],
  copy: ['duplicate', 'outline'],
}

const PLACEHOLDER = '<!-- scarlab-sprite -->'

function symbol(id, [name, style]) {
  const icon = icons.find((i) => i.name === name && i.style === style)
  if (!icon) throw new Error(`[scarlab] иконка "${name}" (${style}) не найдена`)

  // Атрибуты корневого <svg> (fill/stroke/stroke-width…) переносим на <symbol>,
  // чтобы solid- и stroke-иконки рисовались правильно независимо от CSS.
  const { xmlns, viewBox, ...attrs } = icon.svg.attributes
  const attrStr = Object.entries(attrs).map(([k, v]) => ` ${k}="${v}"`).join('')
  const inner = icon.content.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')

  return `<symbol id="i-${id}" viewBox="${viewBox}"${attrStr}>${inner}</symbol>`
}

export default function scarlabSprite(map = ICONS) {
  return {
    name: 'scarlab-sprite',
    transformIndexHtml(html) {
      if (!html.includes(PLACEHOLDER)) return html
      const symbols = Object.entries(map).map(([id, def]) => '  ' + symbol(id, def)).join('\n')
      const sprite = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">\n${symbols}\n</svg>`
      return html.replace(PLACEHOLDER, sprite)
    },
  }
}
