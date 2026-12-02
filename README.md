# Retrieva — Universal RAG Intelligence Platform

<p align="center">
  <strong>Turn your documents into an intelligent, searchable knowledge base.</strong>
</p>

Retrieva is a full-stack Retrieval-Augmented Generation (RAG) platform that allows users to upload documents, organize information into knowledge bases, and interact with their data through AI-powered conversations.

It combines document processing, vector embeddings, hybrid search, and Google's Gemini models to provide context-aware answers grounded in uploaded information.

---

## Features

### 1. Knowledge Base Management
- Create and manage multiple knowledge bases.
- Organize documents and datasets into separate collections.
- Configure chunking and retrieval settings.
- Track ingestion status and source information.

### 2. Multi-Format Document Ingestion
Supports processing different types of files, including:

| Category | Supported formats |
|---|---|
| Documents | PDF, DOC, DOCX |
| Spreadsheets | CSV, XLS, XLSX, XLSM, ODS |
| Presentations | PPTX |
| Text | TXT, MD, RTF |
| Structured data | JSON, JSONL, XML, YAML |
| Code | JS, TS, Python, Java, C, C++, SQL and other supported code formats |
| Archives | ZIP |
| Web content | HTTP/HTTPS URLs |

The ingestion pipeline extracts content, normalizes data, splits documents into chunks, and prepares them for retrieval.

### 3. AI-Powered Embeddings
- Uses Google's Gemini embedding model.
- Generates 768-dimensional vector embeddings.
- Processes embeddings in batches.
- Stores document chunks and embeddings in Supabase using pgvector.

### 4. Hybrid Search
Combines:
- Semantic vector search.
- Keyword-based search.
- PostgreSQL full-text search.
- Fuzzy text matching.
- Structured data retrieval.

This allows users to retrieve relevant information even when their questions do not exactly match the wording in the original documents.

### 5. AI Chat with RAG
- Ask natural-language questions about uploaded documents.
- Retrieve relevant document chunks.
- Generate answers using Gemini.
- Display source references and citations.
- Support conversations with multiple selected knowledge bases.
- Maintain conversation history.

### 6. Analytics and Monitoring
- Knowledge base overview.
- Source and ingestion statistics.
- Ingestion history.
- Retrieval analytics.
- Source exploration.
- Application settings and backend health information.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript |
| Build tool | Vite |
| Styling | Tailwind CSS |
| UI components | shadcn/ui, Radix UI |
| Routing | React Router |
| State and data fetching | Zustand, TanStack Query |
| Backend | Node.js |
| API | Native Node.js HTTP server |
| AI / LLM | Google Gemini API |
| Embeddings | Gemini Embedding API |
| Database | Supabase PostgreSQL |
| Vector search | pgvector |
| Full-text search | PostgreSQL |
| Charts | Recharts |
| Document processing | Custom TypeScript ingestion pipeline |

---

## Architecture

```mermaid
flowchart TD
    A[User] --> B[React + TypeScript Frontend]

    B --> C[Document Ingestion]
    B --> D[Knowledge Base Management]
    B --> E[AI Chat Interface]

    C --> F[File Detection and Parsing]
    F --> G[Text Extraction]
    G --> H[Normalization and Chunking]

    H --> I[Node.js Backend]
    I --> J[Gemini Embeddings]

    J --> K[Supabase PostgreSQL]
    K --> L[pgvector + Full Text Search]

    E --> M[Retrieval Engine]
    M --> L
    L --> N[Relevant Document Chunks]

    N --> O[Gemini Answer Generation]
    O --> P[Grounded AI Response]
    P --> B
```

### How it works

1. The user creates a knowledge base.
2. Documents or URLs are uploaded.
3. The ingestion pipeline identifies the file type and extracts its content.
4. Extracted content is normalized and divided into manageable chunks.
5. The backend generates embeddings using Gemini.
6. Chunks, metadata, and embeddings are stored in Supabase.
7. When a user asks a question, the retrieval engine searches the selected knowledge bases.
8. Relevant chunks are passed to Gemini as context.
9. Gemini generates an answer grounded in the retrieved information.
10. The frontend displays the answer along with source references.

---

## Project Structure

```text
universal-rag-platform/
│
├── ai-rag/
│   ├── gemini.mjs
│   ├── ingest.mjs
│   ├── link_ingest.mjs
│   ├── rag.mjs
│   └── search_and_answer.mjs
│
├── backend/
│   ├── env.mjs
│   ├── index.mjs
│   └── supabase/
│       ├── functions/
│       │   ├── chat/
│       │   ├── crawl/
│       │   ├── embed/
│       │   └── _shared/
│       └── migrations/
│
├── frontend/
│   ├── public/
│   └── src/
│       ├── components/
│       ├── hooks/
│       ├── ingestion/
│       ├── layouts/
│       ├── lib/
│       │   ├── api/
│       │   ├── embeddings.ts
│       │   └── supabase.ts
│       ├── pages/
│       ├── stores/
│       ├── types/
│       ├── App.tsx
│       └── main.tsx
│
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

### Important directories

**`frontend/src/ingestion/`**

Contains the document ingestion pipeline, including file detection, parsing, normalization, chunking, and archive extraction.

**`frontend/src/pages/`**

Contains the application's main pages, including Dashboard, Chat, Knowledge Bases, Upload Sources, Analytics, Settings, and Source Explorer.

**`frontend/src/lib/`**

Contains Supabase integration, API clients, and embedding utilities.

**`ai-rag/`**

Contains the AI and retrieval engine, including Gemini integration, document ingestion, URL ingestion, and RAG search and answer generation.

**`backend/`**

Contains the Node.js API server, environment configuration, and Supabase backend functions and database migrations.

---

# Installation and Setup

## Prerequisites

Install the following before running the application:

- Node.js 20 or newer (LTS recommended).
- npm.
- Git.
- A Supabase account.
- A Google Gemini API key.

Check your Node.js and npm versions:

```bash
node -v
npm -v
```

## 1. Clone the repository

```bash
git clone https://github.com/RounakRajSingh19/gemini.git
```

Navigate into the project:

```bash
cd gemini
```

## 2. Install dependencies

Install the project dependencies from the root directory:

```bash
npm install
```

This installs the dependencies required by both the React frontend and Node.js backend.

## 3. Configure environment variables

Create a `.env` file in the project root.

Copy the example configuration:

```bash
cp .env.example .env
```

Configure the following variables:

```env
# Supabase Configuration
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY

# Gemini API
GEMINI_API_KEY=YOUR_GEMINI_API_KEY

# Backend Configuration
AI_PROXY_PORT=8787
```

### Getting your Supabase credentials

1. Visit https://supabase.com/dashboard
2. Create a new Supabase project.
3. Open Project Settings.
4. Navigate to the API section.
5. Copy your Project URL.
6. Copy your publishable/anon key.

Use the appropriate public client key supported by your Supabase project.

### Getting your Gemini API key

1. Visit https://aistudio.google.com/apikey
2. Sign in with your Google account.
3. Create an API key.
4. Add it to your `.env` file.

**Security:** Never commit `.env` or expose your Gemini API key in frontend code. The Gemini API key is read by the Node.js backend.

## 4. Set up the Supabase database

The project includes SQL migrations in:

```text
backend/supabase/migrations/
```

These migrations create the database schema and search functionality.

Open your Supabase dashboard:

1. Select your project.
2. Open SQL Editor.
3. Create a new SQL query.
4. Copy and execute the migration files in chronological order.

Execute them in this order:

```text
1. 20261202082134_create_rag_platform_schema.sql

2. 20261202082237_create_hybrid_search_function.sql

3. 20261202082331_create_structured_query_function.sql
```

The migrations configure:

- Workspaces.
- Knowledge bases.
- Sources.
- Document chunks.
- Vector embeddings.
- Ingestion jobs.
- Ingestion errors.
- Conversations.
- Messages.
- Structured tables and records.
- Hybrid search functions.
- Structured query functions.
- Required database indexes and extensions.

After running the migrations, verify that the tables and functions are visible in your Supabase project.

**Security note:** The included database schema is configured for a single-tenant development setup with permissive data policies. Review and tighten Row Level Security policies before using it with private or production data.

## 5. Run the application

The project requires two running processes: the frontend and backend.

### Terminal 1 — Start the backend

From the project root:

```bash
npm run dev:api
```

The backend should start at:

```text
http://127.0.0.1:8787
```

### Terminal 2 — Start the frontend

Open another terminal in VS Code.

Run:

```bash
npm run dev
```

Vite should display a local development URL:

```text
http://localhost:5173
```

Open the URL in your browser.

The frontend communicates with the backend through Vite's `/api` proxy.

---

# Available API Endpoints

The local Node.js backend exposes the following endpoints:

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Backend health and configuration status |
| POST | `/api/embed` | Generate Gemini embeddings |
| POST | `/api/ingest` | Ingest and index document chunks |
| POST | `/api/ingest-url` | Fetch and ingest a web URL |
| POST | `/api/rag/chat` | Retrieve context and generate an AI answer |

### Backend health check

After starting the backend, visit:

```text
http://127.0.0.1:8787/api/health
```

A successful response should contain:

```json
{
  "ok": true,
  "gemini_configured": true,
  "supabase_configured": true
}
```

The response also includes the configured embedding and chat model information.

---

# Available Application Pages

| Page | Purpose |
|---|---|
| Chat | Ask questions about selected knowledge bases |
| Dashboard | Overview of knowledge bases and ingestion activity |
| Knowledge Bases | Create and manage knowledge collections |
| Upload Sources | Upload documents and ingest content |
| Source Explorer | Browse indexed sources and their content |
| Ingestion History | Inspect previous ingestion jobs |
| Analytics | Explore application and retrieval statistics |
| Settings | Inspect application and backend configuration |

---

# Available npm Commands

Run these commands from the project root.

| Command | Description |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Start the Vite frontend |
| `npm run dev:api` | Start the Node.js backend |
| `npm run build` | Type-check and build the frontend |
| `npm run preview` | Preview the production frontend build |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript type checking |

---

# Troubleshooting

### 1. Vite: Operation not permitted

On macOS, if the Vite executable encounters a permission or quarantine issue, try:

```bash
xattr -dr com.apple.quarantine .
```

Then reinstall dependencies:

```bash
rm -rf node_modules
npm install
```

Run the frontend again:

```bash
npm run dev
```

### 2. Missing Supabase environment variables

Verify that your root `.env` file contains:

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Restart the frontend after changing environment variables.

### 3. Gemini API errors

Verify that:

- Your API key is valid.
- Gemini API access is enabled.
- Your API quota has not been exceeded.
- The `GEMINI_API_KEY` variable is correctly configured.

### 4. Backend connection errors

Make sure the backend is running:

```bash
npm run dev:api
```

Check:

```text
http://127.0.0.1:8787/api/health
```

### 5. Supabase database errors

Verify that all three SQL migrations have been executed successfully and that the required database functions and tables exist.

---

# Environment Variables

| Variable | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Public Supabase client key |
| `GEMINI_API_KEY` | Gemini API authentication |
| `AI_PROXY_PORT` | Local backend port (default: 8787) |

---

# Future Improvements

Potential extensions to the platform include:

- Additional LLM provider support.
- More advanced reranking strategies.
- Improved document-level metadata filtering.
- Background ingestion workers.
- Advanced access control and multi-user authentication.
- More sophisticated structured-data querying.
- Automated evaluation of retrieval quality.
- Production deployment and monitoring.

---

# Contributing

Contributions, suggestions, and improvements are welcome.

1. Fork the repository.
2. Create a feature branch.
3. Implement your changes.
4. Test your changes.
5. Submit a pull request.

---

# License

Add an appropriate open-source license before distributing or reusing this project.

---

<p align="center">
  <strong>Retrieva — Your Knowledge, Intelligently Connected.</strong>
</p>

<p align="center">
  Built with React, TypeScript, Node.js, Supabase, and Google Gemini.
</p>
