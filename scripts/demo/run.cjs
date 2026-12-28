// Build an isolated web app from the pre-redesign revision and the working tree.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const baseline = '5d5391dc9b4d6d98ae2092b137b79faebe2eae86';
const root = path.resolve(__dirname, '../..');
const sources = ['assets', 'components', 'contexts', 'hooks', 'lib', 'screens', 'theme'];
const cache = path.join(root, '.expo');
fs.mkdirSync(cache, { recursive: true });
const project = fs.mkdtempSync(path.join(cache, 'comparison-'));
process.on('exit', () => fs.rmSync(project, { recursive: true, force: true }));
process.on('SIGINT', () => process.exit());
process.on('SIGTERM', () => process.exit());

function build() {
  const before = path.join(project, 'before');
  const after = path.join(project, 'after');
  fs.mkdirSync(before);
  const gitRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' }).trim();
  let archive;
  try {
    archive = execFileSync('git', ['archive', baseline, ...sources], {
      cwd: gitRoot,
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (error) {
    throw new Error('Run the demo in a full Git checkout that includes ' + baseline + '.', { cause: error });
  }
  execFileSync('tar', ['-xf', '-'], { cwd: before, input: archive });
  for (const name of [...sources, 'functions/settlement.cjs']) {
    fs.cpSync(path.join(root, name), path.join(after, name), { recursive: true });
  }
  for (const dir of [before, after]) {
    fs.copyFileSync(path.join(__dirname, 'App.js'), path.join(dir, 'App.js'));
  }
  for (const name of ['index.js', 'store.js', 'metro.config.js']) {
    fs.copyFileSync(path.join(__dirname, name), path.join(project, name));
  }
  fs.copyFileSync(path.join(root, 'babel.config.js'), path.join(project, 'babel.config.js'));
  fs.writeFileSync(
    path.join(project, 'package.json'),
    JSON.stringify({ name: path.basename(project), main: 'index.js', private: true, version: '1.0.0' }),
  );
  fs.writeFileSync(
    path.join(project, 'app.json'),
    JSON.stringify({ expo: { name: 'ChipTally', slug: 'chiptally-demo', version: '1.0.0' } }),
  );
  execFileSync(
    process.execPath,
    [require.resolve('expo/bin/cli'), 'export', '--platform', 'web', '--output-dir', 'out'],
    {
      cwd: project,
      stdio: 'inherit',
      env: {
        ...process.env,
        CI: '1',
        EXPO_NO_DOTENV: '1',
        EXPO_NO_TELEMETRY: '1',
        EXPO_OFFLINE: '1',
        COREPACK_ENABLE_AUTO_PIN: '0',
      },
    },
  );
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
};
function serve() {
  // Only serve the exported files and the comparison page. No repository or Firebase endpoints.
  const out = path.join(project, 'out');
  const files = new Map();
  for (const name of fs.readdirSync(out, { recursive: true })) {
    if (mime[path.extname(name)]) files.set('/' + name.split(path.sep).join('/'), path.join(out, name));
  }
  files.set('/', path.join(__dirname, 'compare.html'));
  files.set('/theme.js', path.join(root, 'theme/colors.js'));
  files.set('/logo.png', path.join(root, 'assets/chip-logo.png'));
  // The exported files fit in a few MB. Remove the temporary project
  // immediately so Jest and Metro never pick up the duplicate source trees.
  for (const [url, file] of files)
    files.set(url, { type: mime[path.extname(file)], body: fs.readFileSync(file) });
  fs.rmSync(project, { recursive: true, force: true });
  const server = http.createServer((req, res) => {
    const file = files.get(req.url.split('?')[0]);
    if (!file || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': file.type,
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'self'; object-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:",
    });
    res.end(file.body);
  });
  server.listen(0, '127.0.0.1', () =>
    console.log(
      '\nOpen http://127.0.0.1:' + server.address().port + '/ to compare tables. Press Ctrl+C to stop.\n',
    ),
  );
}

build();
serve();
