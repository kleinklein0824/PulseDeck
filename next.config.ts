import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.resolve(__dirname),
  serverExternalPackages: ['@libsql/client', 'undici'],
  experimental: {
    turbopackPluginRuntimeStrategy: 'forceWorkerThreads',
  },
  images: {
    unoptimized: true,
  },
  outputFileTracingExcludes: {
    '*': [
      'data/**',
      'desktop-stage/**',
      'release/**',
      'electron/**',
      'scripts/**',
      '.git/**',
    ],
  },
};

export default nextConfig;
