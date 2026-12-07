import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const expoBinNames =
  process.platform === 'win32' ? ['expo.CMD', 'expo.cmd', 'expo.ps1', 'expo'] : ['expo'];

function expoBinPaths(mobileDir) {
  return expoBinNames.map((binName) => path.join(mobileDir, 'node_modules', '.bin', binName));
}

export function getMobileExpoExecutablePath(mobileDir) {
  return expoBinPaths(mobileDir).find((binPath) => existsSync(binPath)) ?? null;
}

function runNpmInstall(mobileDir) {
  return new Promise((resolve, reject) => {
    const install = spawn('npm', ['install', '--no-audit', '--no-fund'], {
      cwd: mobileDir,
      env: process.env,
      shell: process.platform === 'win32',
      stdio: 'inherit',
    });
    install.on('error', reject);
    install.on('exit', (code, signal) => {
      if (signal) {
        reject(new Error(`npm install was terminated by ${signal}`));
      } else if (code === 0) {
        resolve();
      } else {
        reject(new Error(`npm install exited with code ${code}`));
      }
    });
  });
}

export async function ensureMobileExpoCli(mobileDir, logger = {}) {
  if (getMobileExpoExecutablePath(mobileDir)) {
    return;
  }

  const message = 'Mobile dependencies are missing; running npm install...';
  if (logger.logStep) {
    logger.logStep('deps', message);
  } else {
    console.log(`[start] ${message}`);
  }

  await runNpmInstall(mobileDir);
}
