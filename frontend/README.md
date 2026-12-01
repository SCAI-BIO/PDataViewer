# PDataViewer Frontend

The React frontend for PDataViewer, a web application that helps researchers explore Parkinson's disease cohort datasets, compare variable availability, and identify studies suited to their research needs.

## Introduction

PDataViewer provides interactive tools for exploring the Parkinson's disease data landscape:

- **Cohorts:** Compare study characteristics, participant counts, and data-access information.
- **Biomarkers:** Explore biomarker distributions across cohorts and diagnosis groups.
- **Study Picker:** Rank cohorts by the availability of selected variables.
- **Mappings:** Visualize semantic relationships between variables across cohort studies.
- **Longitudinal:** Explore measurement availability across follow-up visits.
- **Contact Us:** Find information about the PDataViewer team.
- **Race Distribution:** Explore recorded race selections across cohort studies.

The frontend communicates with the PDataViewer FastAPI backend.

## Technology Stack

- [React](https://react.dev/) with TypeScript
- [Vite](https://vite.dev/) for development and production builds
- [React Router](https://reactrouter.com/) with `HashRouter` for client-side navigation
- [Tailwind CSS](https://tailwindcss.com/) and locally maintained UI components based on [Base UI](https://base-ui.com/) and shadcn/ui patterns
- [TanStack Query](https://tanstack.com/query/latest) for API requests and caching
- [TanStack Table](https://tanstack.com/table/latest) for data tables
- [Apache ECharts](https://echarts.apache.org/) and [D3](https://d3js.org/) for visualizations
- [Vitest](https://vitest.dev/) for unit and integration testing
- [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) for component testing
- [Mock Service Worker](https://mswjs.io/) for API request mocking
- [Playwright](https://playwright.dev/) for browser-based end-to-end testing
- [Oxlint](https://oxc.rs/docs/guide/usage/linter) for linting

## Requirements

- [Node.js](https://nodejs.org/) 26 recommended; see the `engines` field in `package.json` for other supported versions
- npm
- A running PDataViewer FastAPI backend for data-dependent application features (not required for automated frontend tests)
- Chromium installed through Playwright for end-to-end testing

Project dependencies are installed locally with npm. No global React or Vite installation is required.

## Installation

Clone the repository, navigate to the frontend directory, and install dependencies from the lockfile:

```bash
git clone https://github.com/SCAI-BIO/PDataViewer.git
cd PDataViewer/frontend
npm ci
```

When modifying dependencies, use `npm install` and commit the updated `package.json` and `package-lock.json`.

## Configuration

The frontend uses one Vite build-time variable:

| Variable       | Required for production Docker build | Description                                        |
| -------------- | ------------------------------------ | -------------------------------------------------- |
| `VITE_API_URL` | Yes                                  | Browser-accessible base URL of the PDataViewer API |

### Local development

Create an `.env.local` file in the frontend project root:

```dotenv
VITE_API_URL=/api
```

When the development proxy is configured in `vite.config.ts`, requests to `/api` are forwarded to the local backend (by default, `http://localhost:5000`). Start FastAPI on that port before using data-dependent features.

If supported by your `vite.config.ts`, `API_PROXY_TARGET` can override the development proxy target:

```dotenv
API_PROXY_TARGET=http://localhost:5000
```

`API_PROXY_TARGET` is a Vite development-server setting, not a variable exposed to browser code by the `VITE_*` convention.

### Google Analytics

The GA4 measurement ID is currently configured directly in `src/lib/analytics.ts`; **`VITE_GA_MEASUREMENT_ID` is not required**.

The analytics consent provider controls when Google's script is loaded and tracks React Router page views after permission has been granted. The measurement ID is public, but analytics credentials must never be embedded into frontend code.

**Development note:** With a hardcoded, valid measurement ID, accepting analytics during local development may send actual events. Use a deliberate development-only exclusion or a separate GA4 property if development traffic must be excluded.

### Production configuration

GitHub Actions supplies the public `VITE_API_URL` repository variable to Docker through a build argument:

```yaml
build-args: |
  VITE_API_URL=${{ vars.VITE_API_URL }}
```

Vite embeds `VITE_*` values into the JavaScript bundle at build time. These values are publicly accessible and must not contain credentials or secrets. Setting an environment variable in the running Nginx container does not change an already compiled API URL.

**Important:** The Vite development proxy does not run in the production Nginx image. A production build with `VITE_API_URL=/api` needs an Nginx, ingress, or other reverse proxy that routes `/api` to the backend. Otherwise, provide an absolute browser-accessible API URL.

## Usage

### Start the frontend locally

```bash
npm run dev
```

By default, Vite serves the application at [http://localhost:5173](http://localhost:5173), with hot module replacement.

### Build for production

Run TypeScript checks and create the optimized static build:

```bash
npm run build
```

`build` runs `tsc -b && vite build`. The output is written to `dist/`.

Preview that output locally:

```bash
npm run preview
```

The preview server is intended for verification, not production hosting.

## Docker

The production image uses a multistage build: Node.js installs dependencies and runs Vite; Nginx serves the generated static files.

### Build the production image

From `frontend/`, for a local backend reachable from the browser on port 8000:

```bash
docker build \
  -f Dockerfile.prod \
  --build-arg VITE_API_URL=http://localhost:8000 \
  -t pdataviewer-frontend:local \
  .
```

Or from PowerShell:

```powershell
docker build `
  -f Dockerfile.prod `
  --build-arg VITE_API_URL=http://localhost:8000 `
  -t pdataviewer-frontend:local `
  .
```

Change the API URL to match the environment. Because the browser sends the API requests, `localhost` refers to the browser user's machine, **not** the frontend container. When using an absolute API URL on a separate origin, add the frontend origin to the backend's CORS configuration.

### Run the production container

```bash
docker run --rm -p 8080:80 pdataviewer-frontend:local
```

Open [http://localhost:8080](http://localhost:8080). Nginx serves the React application on container port 80.

### Development container

If `Dockerfile.dev` is configured for the React/Vite development server, it can be built with:

```bash
docker build -f Dockerfile.dev -t pdataviewer-frontend:dev .
```

The container configuration must expose the Vite port (typically 5173) and bind Vite to `0.0.0.0` for host access. For hot reload, mount the source directory and keep container-installed `node_modules` on a separate volume.

When the backend runs in another Compose service, configure the development proxy to target that service name instead of `localhost`.

## Development Checks

Run the standard local development checks:

```bash
npm run check
```

This runs Oxlint with warnings treated as errors, the Vitest
suite, TypeScript validation, and the Vite production build.

### Unit and Integration Testing

The frontend uses Vitest, React Testing Library, and Mock
Service Worker (MSW) to test application behavior.

Tests are colocated with their implementations under `src/`.
Shared testing utilities and synthetic API fixtures are
located in `src/test/`.

```bash
npm run test
```

Run the complete suite once:

```bash
npm run test:run
```

Run the complete suite with coverage:

```bash
npm run test:coverage
```

Coverage is collected using V8 and must satisfy the following
global thresholds:

| Metric     | Minimum coverage |
| ---------- | ---------------: |
| Statements |              90% |
| Branches   |              80% |
| Functions  |              95% |
| Lines      |              95% |

Generated UI primitives in `src/components/ui/`, test files,
test infrastructure, and TypeScript declaration files are
excluded from coverage measurement.

The coverage report is available at `coverage/index.html`.

### End-to-End Testing

Playwright tests are located in `e2e/` and execute against
the compiled production application.

Install the required Chromium browser:

```bash
npx playwright install chromium
```

On Linux, install the browser and its system dependencies:

```bash
npx playwright install --with-deps chromium
```

Run all browser tests:

```bash
npm run test:e2e
```

Playwright automatically builds the application and starts
the Vite preview server. No separately running FastAPI
backend, PostgreSQL database, or Keycloak instance is
required.

The suite uses two browser projects:

- `desktop`: Desktop Chromium.
- `mobile`: Chromium with Pixel 7 device emulation.

Browser requests are intercepted using the shared MSW
handlers. External network requests, including Google
Analytics, are blocked.

The end-to-end suite covers navigation, responsive layouts,
cohort comparison, study ranking, biomarker distributions,
longitudinal measurements, semantic mappings, race
distribution, SVG exports, and analytics consent.

### Available Commands

| Command                   | Purpose                                |
| ------------------------- | -------------------------------------- |
| `npm run lint`            | Run Oxlint                             |
| `npm run lint:fix`        | Apply automatic lint fixes             |
| `npm run lint:ci`         | Run linting with warnings denied       |
| `npm run typecheck`       | Validate TypeScript projects           |
| `npm run test`            | Run Vitest in watch mode               |
| `npm run test:run`        | Run Vitest once                        |
| `npm run test:coverage`   | Run Vitest with coverage enforcement   |
| `npm run test:e2e`        | Run Playwright tests                   |
| `npm run test:e2e:ui`     | Open Playwright's interactive UI       |
| `npm run test:e2e:headed` | Run tests in a visible browser         |
| `npm run test:e2e:report` | Open the Playwright HTML report        |
| `npm run build`           | Type-check and build production assets |
| `npm run check`           | Run standard local development checks  |

Individual browser specifications and projects can be
selected through the Playwright CLI:

```bash
npm run test:e2e -- --project=desktop
npm run test:e2e -- --project=mobile
npm run test:e2e -- biomarkers.spec.ts
```

### Continuous Integration

The GitHub Actions frontend workflow performs:

1. Dependency installation using `npm ci`.
2. Oxlint validation.
3. Vitest tests with coverage enforcement.
4. Coverage and test-result uploads to Codecov.
5. Playwright Chromium installation.
6. Production build and end-to-end testing.
7. Playwright report and diagnostic artifact uploads.

Vitest coverage and Playwright test results are reported
separately. Browser tests do not contribute to Vitest's
source-code coverage measurements.

Playwright reports, failure screenshots, and traces are
available through GitHub Actions artifacts.

A complete local verification can be performed with:

```bash
npm run lint:ci
npm run typecheck
npm run test:coverage
npm run test:e2e
```

## Application Structure

The frontend uses a feature-oriented architecture:

```text
src/
├── app/
│   ├── layouts/
│   └── router.tsx
├── components/
│   ├── feedback/
│   ├── forms/
│   ├── layout/
│   ├── privacy/
│   └── ui/
├── features/
│   ├── biomarkers/
│   ├── cohorts/
│   ├── contact-us/
│   ├── home/
│   ├── longitudinal/
│   ├── mappings/
│   └── study-picker/
├── hooks/
├── lib/
├── index.css
└── main.tsx
```

Pages and feature-specific components live in `features/`; shared UI components, API utilities, and reusable hooks are organized outside those directories.

## Deployment

Production images are built in CI and deployed with Docker, Kubernetes, and Helm. The release workflow supplies `VITE_API_URL` at **build time**, and the Nginx image serves the generated static files.

Different API URLs require separate production builds unless runtime frontend configuration is implemented. Ingress and backend routing must be configured separately from the Vite development proxy.

## Further Resources

- [React Documentation](https://react.dev/learn)
- [Vite Documentation](https://vite.dev/guide/)
- [PDataViewer Repository](https://github.com/SCAI-BIO/PDataViewer)
- [PDataViewer Documentation](https://github.com/SCAI-BIO/PDataViewer/wiki)

```

```
