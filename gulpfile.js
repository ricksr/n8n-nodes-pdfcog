const { src, dest, parallel } = require("gulp");

function copyNodeIcons() {
  return src("nodes/**/*.{png,svg,json}").pipe(dest("dist/nodes"));
}

function copyCredentialIcons() {
  return src("credentials/**/*.{png,svg}").pipe(dest("dist/credentials"));
}

const assets = parallel(copyNodeIcons, copyCredentialIcons);
exports["build:assets"] = assets;
exports["build:icons"] = assets;