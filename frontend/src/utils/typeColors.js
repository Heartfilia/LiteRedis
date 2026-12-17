// 类型颜色映射
export const TYPE_COLORS = {
  string: { bg: '#e8f5e9', dot: '#4CAF50', text: '#2e7d32', label: 'STRING' },
  hash:   { bg: '#e3f2fd', dot: '#2196F3', text: '#1565c0', label: 'HASH' },
  list:   { bg: '#fff3e0', dot: '#FF9800', text: '#e65100', label: 'LIST' },
  set:    { bg: '#f3e5f5', dot: '#9C27B0', text: '#6a1b9a', label: 'SET' },
  zset:   { bg: '#fce4ec', dot: '#F44336', text: '#b71c1c', label: 'ZSET' },
  stream: { bg: '#e0f7fa', dot: '#00BCD4', text: '#006064', label: 'STREAM' },
}

const dark = {
  string: ['#173f37', '#88e3b2'], hash: ['#203e64', '#a1caff'],
  list: ['#4b341e', '#ffca87'], set: ['#3b2b57', '#dcb5ff'],
  zset: ['#52283d', '#ffafc5'], stream: ['#134351', '#98e6f4'],
}

export function getTypeColor(type, theme) {
  const name = type?.toLowerCase()
  const base = Object.hasOwn(TYPE_COLORS, name) ? TYPE_COLORS[name] : { bg: '#edf1f6', dot: '#9e9e9e', text: '#52647c', label: type?.toUpperCase() || 'UNKNOWN' }
  if (theme !== 'dark') return base
  const [bg, text] = Object.hasOwn(dark, name) ? dark[name] : ['#344155', '#dbe3ef']
  return { ...base, bg, text }
}
