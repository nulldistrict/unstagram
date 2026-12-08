// SPDX-License-Identifier: GPL-3.0-or-later
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");

const options = {
  entryPoints: ["src/main.ts"],
  bundle: true,
  format: "iife",
  target: "es2020",
  minify: !watch,
  outfile: "dist/unstagram.js",
  legalComments: "none",
  banner: { js: "/*! unstagram | GPL-3.0-or-later | https://github.com/nulldistrict/unstagram */" },
  logLevel: "info",
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}
