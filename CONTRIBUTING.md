# Contributing

Thanks for your interest in contributing to Cartographer.

## Getting Started

1. Fork the repo and clone your fork
2. Install dependencies: `npm install`
3. Copy `.env.example` to `.env.local` and fill in your Neo4j credentials
4. Start the dev server: `npm run dev`
5. Open [http://localhost:3000](http://localhost:3000)

## Development

- **Lint**: `npm run lint`
- **Build**: `npm run build`
- **LLM config**: Go to `/settings` to configure your LLM provider

## Submitting Changes

1. Open an issue first to discuss what you'd like to change
2. Create a branch from `master`
3. Make your changes and ensure `npm run build` passes
4. Submit a pull request with a clear description of the change

## Code Style

- TypeScript throughout — follow existing patterns
- Zustand for client state, Next.js API routes for server logic
- Zod for schema validation
- Tailwind CSS for styling
