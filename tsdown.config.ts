import { readFile } from 'node:fs/promises'
import { defineConfig } from 'tsdown'

export default defineConfig([
  {
    entry: { index: 'src/index.ts' }, outDir: 'lib', platform: 'node',
    format: 'esm', fixedExtension: false, dts: false, clean: false,
  },
  {
    entry: { client: 'src/client/index.ts' }, outDir: 'lib', platform: 'browser',
    format: 'cjs', dts: false, clean: false,
    deps: { neverBundle: ['react', 'react/jsx-runtime', 'react-dom'] },
    plugins: [{
      name: 'guga-assets',
      resolveId(source) { if (source === './guga.css') return '\0guga-style' },
      async load(id) {
        if (id.endsWith('.svg')) {
          const data = (await readFile(id)).toString('base64')
          return 'export default ' + JSON.stringify('data:image/svg+xml;base64,' + data)
        }
        if (id === '\0guga-style') {
          const css = await readFile(new URL('./src/client/guga.css', import.meta.url), 'utf8')
          return 'const node = document.querySelector("style[data-dsh-guga]") ?? document.createElement("style"); '
            + 'node.dataset.dshGuga = ""; node.textContent = ' + JSON.stringify(css)
            + '; if (!node.isConnected) document.head.appendChild(node);'
        }
      },
    }],
    outputOptions: {
      entryFileNames: 'client.js',
      banner: 'window.__ModuleLoader__.load({ id: "dsh-guga-plugin", factory: (require) => {',
      intro: 'var module = { exports: {} }; var exports = module.exports;',
      footer: 'return module.exports; } });',
    },
  },
])
