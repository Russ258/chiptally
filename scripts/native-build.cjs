const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const source = path.resolve(__dirname, '..');
const temporaryRoot = os.tmpdir().includes(' ') ? '/private/tmp' : os.tmpdir();
const buildDirectory = fs.mkdtempSync(path.join(temporaryRoot,'chiptally-native-'));
const excluded = new Set(['.git','node_modules','ios','android','.expo','dist','web-build']);

// Runs one native build command in an isolated path with a UTF-8 locale and reports failures immediately.
function run(command, args) {
  const result = spawnSync(command,args,{cwd:buildDirectory,stdio:'inherit',env:{...process.env,LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8'}});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

// Copies the source into a path without spaces so regenerated native script phases remain buildable.
function main() {
  fs.cpSync(source,buildDirectory,{recursive:true,filter:(filename) => filename === source || !excluded.has(path.basename(filename))});
  console.log(`Native build workspace: ${buildDirectory}`);
  run('npm',['ci']);
  run(path.join(buildDirectory,'node_modules','.bin','expo'),['run:ios',...process.argv.slice(2)]);
}
main();
