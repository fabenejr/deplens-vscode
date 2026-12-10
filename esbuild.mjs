import * as esbuild from 'esbuild'

const production = process.argv.includes('--production')
const watch = process.argv.includes('--watch')

/** @type {import('esbuild').BuildOptions} */
const options = {
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.cjs',
  bundle: true,
  platform: 'node',
  // jsonc-parser's CommonJS build requires files that bundling would miss.
  mainFields: ['module', 'main'],
  format: 'cjs',
  target: 'node20',
  external: ['vscode'],
  minify: production,
  sourcemap: !production,
  logLevel: 'info',
  plugins: watch
    ? [
        {
          // `$esbuild-watch` in .vscode/tasks.json waits for this line; esbuild
          // prints "[watch] build finished" itself.
          name: 'watch-start',
          setup(build) {
            build.onStart(() => console.log('[watch] build started'))
          },
        },
      ]
    : [],
}

if (watch) {
  const context = await esbuild.context(options)
  await context.watch()
} else {
  await esbuild.build(options)
}
