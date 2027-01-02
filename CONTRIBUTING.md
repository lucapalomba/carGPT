# Contributing to CarGPT

First off, thank you for considering contributing to CarGPT! 🎉

## How Can I Contribute?

### Reporting Bugs

Before creating bug reports, please check the existing issues to avoid duplicates. When creating a bug report, include:

- **Clear description** of the issue
- **Steps to reproduce** the behavior
- **Expected behavior**
- **Actual behavior**
- **Screenshots** if applicable
- **Environment details** (OS, Node version, Ollama version, model used)

### Suggesting Enhancements

Enhancement suggestions are welcome! Please provide:

- **Clear description** of the enhancement
- **Use case** - why would this be useful?
- **Possible implementation** approach (if you have ideas)

### Pull Requests

1. **Fork** the repository
2. **Create a branch** (`git checkout -b feature/amazing-feature`)
3. **Make your changes**
4. **Test thoroughly** - ensure the app works with your changes
5. **Commit** with clear messages (`git commit -m 'feat: add amazing feature'`)
6. **Push** to your branch (`git push origin feature/amazing-feature`)
7. **Open a Pull Request**

#### PR Guidelines

- Follow the existing code style
- Update documentation if needed
- Add comments for complex logic
- Test with Ollama before submitting
- **Commit Messages**: Validated by a deterministic Conventional Commits format check (blocking); a local-model grammar/typo pass is advisory only.
- Keep PRs focused - one feature/fix per PR

### Testing

All new features and bug fixes should include tests. We maintain a comprehensive test suite:

- **Unit & API Tests**: For individual functions, services and API endpoints (Supertest). Run with `npm run test:unit`.
- **E2E Tests**: For user flows. Run with `npm run test:e2e`.
- **Coverage**: Enforced by Vitest — **server**: 93% lines / 90% functions / 84% branches / 93% statements; **web**: 93% / 93% / 84% / 93%; **shared**: 93% / 93% / 84% / 93%. Run `npm run test:coverage` to check; CI fails if these floors regress (the pre-push hook runs lint and unit tests only).

Before submitting a PR, ensure all tests pass and coverage is maintained.

## Development Setup

```bash
# Clone your fork
git clone https://github.com/lucapalomba/CarGPT.git
cd CarGPT

# Install dependencies
npm install

# Setup environment
cp apps/server/.env.example apps/server/.env

# Ensure Ollama is running
ollama serve

# Start development server
npm run dev
```

## Code Style

- Use **ES6+ features** (async/await, arrow functions, etc.)
- **Consistent naming**: camelCase for variables/functions, PascalCase for classes
- **Meaningful names**: `currentCars` not `arr`, `showResults` not `func1`
- **Comments in English** for all code
- **Error handling**: Always use try-catch for async operations
- **Async/await** preferred over promises

## Project Structure

This project uses a **Monorepo** architecture with NPM Workspaces:

```text
CarGPT/
├── apps/
│   ├── web/           # React Frontend (Vite + TS + Chakra UI)
│   └── server/        # Express Backend (Node.js + TS)
├── packages/
│   └── shared/        # API contract: Zod schemas + inferred TS types (@cargpt/shared)
├── docs/              # Project documentation
├── scripts/           # Utility scripts (e.g., commit validation, catalog pipeline)
├── package.json       # Root configuration and workspace definitions
└── apps/server/.env   # Local server environment config (git-ignored, copy from .env.example)
```

### API contract (`packages/shared`)

The Zod schemas in `packages/shared/index.ts` are the single source of truth for the
API request/response contract; the TypeScript types are derived from them with
`z.infer`. The package is compiled to `packages/shared/dist` — `npm install` builds it
through the root `prepare` script, and after editing the schemas run
`npm run build:shared` before starting the server, the web app or the tests. A contract
test (`apps/server/src/routes/__tests__/swagger.test.ts`) fails when the `Car` or
`SearchResponse` field lists or required fields in `swagger.json` drift from the shared
schemas.

## Areas for Contribution

### High Priority
- [x] Improve JSON parsing reliability from Ollama responses (Zod validation + retries)
- [x] Add loading states and better error messages
- [x] Support for more Ollama models (configuration)
- [x] Unit tests for API endpoints
- [x] Integration tests
- [ ] Visual regression testing for UI components

### Medium Priority
- [x] Price filters (budget ranges)
- [ ] Save/export comparison results (PDF, JSON)
- [ ] Fuel type filters (electric, hybrid, diesel, petrol)
- [ ] Year range filters
- [x] Car images integration
- [x] Internationalization (browser language detection + AI translation)

### Low Priority / Nice to Have
- [ ] Dark mode
- [ ] Search history
- [ ] Favorites system
- [ ] Share results via URL
- [ ] Progressive Web App (PWA)
- [ ] Voice input for requirements


## Questions?

Feel free to open an issue with the `question` label or reach out to the maintainers.

## Code of Conduct

### Our Pledge

We are committed to providing a welcoming and inclusive experience for everyone.

### Our Standards

- Be respectful and constructive
- Welcome newcomers
- Focus on what's best for the community
- Show empathy towards others

### Unacceptable Behavior

- Harassment or discriminatory language
- Trolling or insulting comments
- Personal or political attacks
- Publishing others' private information

## Recognition

Contributors will be recognized in the README.md file.

---

Thank you for contributing! 🚗💨
