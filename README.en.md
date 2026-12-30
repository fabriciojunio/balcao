# Balcão

*[Leia em português](README.md)*

Customer service, negotiation and trade-in appraisal of used phones over WhatsApp, for mobile phone
stores.

What sets it apart from off-the-shelf chatbots is one architectural decision: **the language model
does not write numbers**. It understands the customer, picks the conversation strategy and calls
functions. The cash price, the installments, the maximum discount and the trade-in value are
calculated by deterministic code that is tested and versioned. The final message still goes through
an auditor that checks every digit before it is sent.

This solves the problem that started the project: bots built on top of a giant prompt begin to make
up device prices every time the vendor updates the model underneath. Here a made-up price never
reaches the customer, because no path in the code would let it through.

## See it running in 30 seconds

```bash
npm ci
npm run demo
```

It runs a full conversation (stock lookup, installments, negotiation in rounds, used phone
checklist, quote and trade-in proposal) with no database, no GPU and no WhatsApp.

## Status

| Module | Status |
| --- | --- |
| Pricing engine (margin, discount in rounds, installments) | done |
| Used phone appraisal engine (deductions, refusals, checklist) | done |
| Output auditor and placeholder resolution | done |
| State machine and tool catalog | done |
| Tools connected to the repositories | done |
| Conversation orchestrator | done |
| Model layer (Ollama, OpenAI-compatible, simulator, fallback) | done |
| WhatsApp Cloud API channel with signature verification | done |
| Persistence in PostgreSQL | done |
| Dashboard: queue, take over a conversation, approve a proposal, audit trail, kill switch | done |
| Per-store configuration validated by schema | done |
| Suite of reference conversations | done |
| Audio transcription, photo as a pre-appraisal, image sending | done |
| Screening of requests for a human and opt-outs, before the model | done |
| A message split into several becomes one, one conversation at a time per phone | done |
| Retry on transient sending failures, with no risk of sending twice | done |
| Dashboard: stock, versioned pricing policy and trade-in table | done |
| Dashboard: export, correct and delete customer data (LGPD, the Brazilian data protection law) | done |
| Operation metrics in the dashboard and scraping at `/metricas` (Prometheus) | done |
| Phone alert for the person on duty when a customer is waiting for a salesperson | done |
| Follow-up with people who gave consent, at most twice | code done, depends on a template approved by Meta |
| Retention purge, scheduled or inside the server | done |
| Stock import from a CSV file | done |
| Direct connector to the store's ERP | depends on the first store's system |

`514 unit tests` plus `40 integration tests` against a real PostgreSQL.
88% coverage overall and above 95% in the domain.

```bash
make verify                                    # types, lint, coverage, configuration
DATABASE_URL=... npm run test:integration      # needs the database up
```

## Running locally

```bash
cp .env.example .env       # fill in SESSION_SECRET and DATABASE_URL
make db-up                 # PostgreSQL in a container
npm run db:push
npm run db:seed            # creates the store, the dashboard user and a sample stock
npm run dev
```

- Dashboard: `http://localhost:3000/painel`
- Conversation simulator: `http://localhost:3000/simulador`
- Health check: `http://localhost:3000/saude`
- Meta webhook: `POST /api/whatsapp`

Full check before opening a PR:

```bash
make verify                # types + lint + coverage + configuration
```

## Operation

| Command | What it does |
| --- | --- |
| `npm run estoque:importar -- estoque.csv --simular` | Checks the CSV. Without `--simular`, it saves. One bad line rejects the whole file |
| `npm run expurgar -- --simular` | Counts what is past the retention period. Without `--simular`, it deletes |
| `npm run retomar -- --simular` | Counts who can be contacted again. Without `--simular`, it sends |

With `ROTINAS_INTERNAS=true`, the server runs the purge once a day and the follow-up every hour. Use
it only when a single process is running; with more than one, schedule the commands instead.

CSV columns: `sku`, `descricao`, `categoria`, `preco`, `custo` and `quantidade`, plus `memoria_gb`,
`cor` and `etiquetas` (separated by `|`), which are optional.

## How a reply works

```
customer message
  -> webhook checks the Meta signature and discards redeliveries
  -> state machine decides which tools the model can see
  -> model returns a closed object, with {{placeholders}} instead of numbers
  -> domain tools calculate the real values
  -> system replaces the placeholders
  -> auditor checks every number against the recorded lookups
  -> send, or try again, or hand over to a salesperson
```

Two auditor failures in the same conversation end the agent's participation and call a person. There
is no third attempt.

## Structure

```
lib/
  dinheiro.ts            amounts in whole cents, formatting and parsing in pt-BR
  result.ts              explicit Result instead of exceptions
  portas.ts              interfaces for everything external to the domain
  dominio/preco.ts       margin, floor, concession per round, installments  (pure function)
  dominio/troca.ts       used phone appraisal, deductions, refusals, checklist  (pure function)
  dominio/proposta.ts    combines product and quote, checks the overall margin
  dominio/conversa.ts    states, transitions and visible tools
  auditor/               number extraction, placeholders, final check
  ferramentas/           closed contract and execution over the repositories
  modelo/                versioned prompt, Ollama, OpenAI-compatible, simulator
  adaptadores/           memory (tests), Prisma (production), WhatsApp
  tenant/                schema and loading of each store's configuration
  pipeline.ts            the full path between the model and WhatsApp
  orquestrador.ts        puts everything together and drives the conversation
app/                     HTTP server, webhook, dashboard and simulator
evals/                   suite of reference conversations and its runner
config/tenants/          per-store configuration (only the example goes to the repository)
prisma/                  data model and initial load
```

`dominio/preco.ts` and `dominio/troca.ts` import nothing from outside: no database, no HTTP, no AI.
If someone ever needs to call the model from inside them to "decide better", the project has gone
back to its original problem.

## Adding a new store

The code is not touched. Copy `config/tenants/loja-exemplo.yml`, adjust the values and run
`npm run config:validar`. The configuration holds the tone of voice, margin floor, discount cap per
category, concession per round, real rates for each installment plan, trade-in table with deductions
per defect, refusal conditions, approval limits, stock connector and legal texts.

An invalid configuration stops that store from starting and does not affect the others.

## Language model

In production, `modelo.primario` points to a local runtime (Ollama or OpenAI-compatible) with an
**exact version**, never a generic alias. `modelo.contingencia` takes over by itself if the main one
goes down.

Since every business decision was taken out of the AI, a large model is not needed: 14B to 32B is
enough, and that is what makes a server inside the store viable.

## Documentation

The documents below are in Portuguese.

- [docs/arquitetura.md](docs/arquitetura.md): the layers and why they exist
- [docs/apresentacao-cliente.html](docs/apresentacao-cliente.html): demonstration for the store owner, with real conversations. To get a PDF, open it in the browser and print it in A4
- [docs/pesquisa.md](docs/pesquisa.md): what market research and the law changed in the system
- [docs/homologacao.md](docs/homologacao.md): how to deploy to staging
- [docs/roadmap.md](docs/roadmap.md): what is left, in order
- [CONTRIBUTING.md](CONTRIBUTING.md): commit and code conventions
- [SECURITY.md](SECURITY.md): threat model and how to report a vulnerability
- [LGPD.md](LGPD.md): personal data, legal basis, retention and data subject rights

## License

Proprietary software. Use requires a license.
