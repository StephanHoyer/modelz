'use strict'

import terser from '@rollup/plugin-terser'

export default [
  {
    input: './src/index.js',
    output: {
      file: 'modelz.js',
      exports: 'default',
      format: 'umd',
      name: 'modelz',
      sourcemap: true,
    },
    plugins: process.env.TEST ? [] : [terser()],
  },
  {
    input: './src/index.js',
    output: {
      file: 'modelz.min.js',
      exports: 'default',
      format: 'umd',
      name: 'modelz',
      sourcemap: true,
    },
    plugins: [terser()],
  },
]
