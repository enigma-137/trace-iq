#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { API_URL, ensureConfigured, useCliLogin } from './client.js';
import { createServer } from './server.js';

const source = useCliLogin();
ensureConfigured();

const server = createServer();
await server.connect(new StdioServerTransport());
console.error(`TraceIQ MCP server connected to ${API_URL}${source === 'cli-login' ? ' with your TraceIQ CLI login' : ''}.`);
