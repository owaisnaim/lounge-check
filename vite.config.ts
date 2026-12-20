import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { lookupCreditCard } from './api/lookup';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      {
        name: 'lounge-lookup-dev-middleware',
        configureServer(server) {
          server.middlewares.use('/api/lookup', async (req, res) => {
            res.setHeader('Content-Type', 'application/json');
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end(JSON.stringify({ error: 'Method not allowed' }));
              return;
            }

            let rawBody = '';
            req.on('data', (chunk) => {
              rawBody += chunk;
            });
            req.on('end', async () => {
              try {
                const parsed = JSON.parse(rawBody || '{}') as { cardName?: string };
                const apiKey = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY;
                const tavilyKey = env.TAVILY_API_KEY || process.env.TAVILY_API_KEY;
                const result = await lookupCreditCard(parsed.cardName ?? '', apiKey, tavilyKey);
                res.statusCode = result.status;
                res.end(JSON.stringify(result.body));
              } catch {
                res.statusCode = 400;
                res.end(JSON.stringify({ error: 'Invalid JSON body' }));
              }
            });
          });
        },
      },
    ],
    build: {
      assetsInlineLimit: 10240,
    },
    server: {
      port: 5174,
    },
  };
});
