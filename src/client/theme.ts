import { useEffect, useState } from 'react'

function readTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'light'
  for (const node of [document.body, document.documentElement]) {
    if (node?.dataset.theme === 'dark' || node?.dataset.theme === 'light') return node.dataset.theme
    if (node?.classList.contains('dark')) return 'dark'
    if (node?.classList.contains('light')) return 'light'
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function useTheme() {
  const [theme, setTheme] = useState(readTheme)
  useEffect(() => {
    const update = () => setTheme(readTheme())
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const observer = new MutationObserver(update)
    for (const node of [document.documentElement, document.body]) {
      observer.observe(node, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    }
    media.addEventListener('change', update)
    update()
    return () => {
      observer.disconnect()
      media.removeEventListener('change', update)
    }
  }, [])
  return theme
}
