
# AI prompts and disclosure of AI-assisted development

## 1. Development Approach and Responsibility

This project was completed through an **author-led, AI-assisted engineering workflow**. I was responsible for understanding the assignment, translating its requirements into technical constraints, directing the development process, integrating the generated components, executing the system in my environment, identifying implementation gaps, coordinating corrections, and validating the final results.

I used AI assistants as development tools for code generation, technical suggestions, debugging support, test development, and documentation. However, AI-generated output was not treated as verified or production-ready by default. I reviewed the proposed solutions, checked them against the assignment requirements, ran the application and tests, investigated failures, requested corrections, and verified the resulting changes.

A substantial portion of the initial source code, automated tests, evaluation scripts, synthetic data generator, and documentation was generated with AI assistance. I am disclosing this explicitly rather than presenting AI-generated code as code written entirely by me.

**My responsibility was to guide the engineering work, make and review technical decisions, integrate the components, operate the complete system, identify problems, verify corrections, and take responsibility for the submitted implementation and reported results.** The AI assistants did not execute or independently validate the project in my development environment.

The application also uses AI at runtime for invoice extraction. This is separate from the AI tools used during development.

## 2. AI Tools and Technologies Used

| Tool / Technology | Usage | Role |
|---|---|---|
| Claude (Anthropic), chat interface | Development assistance | Architecture suggestions, initial code generation, validation logic, tests, evaluation scripts, synthetic data generation, debugging support, and documentation |
| Gemini (Google), chat interface | Development assistance | Selected bug fixes and OCR preprocessing improvements |
| Gemini API (`gemini-2.5-flash`) | Runtime | Extracts structured invoice information from OCR or parsed document text |
| sentence-transformers (`all-MiniLM-L6-v2`) | Runtime | Generates local embeddings for semantic search, stored in Qdrant |

The development assistants received assignment requirements, code excerpts, compiler errors, Docker output, test results, evaluation output, screenshots, and receipt images used for evaluation-label preparation.

The runtime Gemini API receives extracted document text in sections of up to 12,000 characters. Original images and files are not sent to the API.

## 3. Engineering Responsibilities and Division of Work

The following table distinguishes AI-assisted implementation from the engineering responsibilities I personally carried out.

| Engineering Area | AI Assistance | My Engineering Responsibilities | Verification |
|---|---|---|---|
| Requirement analysis | Suggested an implementation approach and architecture | Reviewed the assignment, required strict compliance with the specified technologies, organized the development workflow, and requested the project structure before implementation | Checked the implementation against the assignment requirements |
| Project setup and integration | Generated initial project code and configuration | Created the project files, organized the generated components, configured the project, and brought the services together for execution | Project builds and Docker execution |
| Backend (NestJS, BullMQ, TypeORM) | Generated the initial implementation | Integrated the backend into the project, executed builds and runtime checks, investigated errors, and applied corrections | Compiler output, tests, and live API checks |
| OCR service (FastAPI, PyMuPDF, Tesseract, pandas) | Generated the initial implementation and assisted with preprocessing changes | Integrated and ran the OCR service, checked its output, reported incorrect behavior, and reviewed changes using `git diff` | OCR tests and evaluation results |
| Frontend (Next.js) | Generated the initial implementation | Integrated the frontend with the backend and checked the application through actual execution | Live application checks |
| Docker and service execution | Provided configuration and setup guidance | Set up and ran the services, checked build failures and runtime behavior, and worked through environment-related issues | Docker builds and live service execution |
| Validation and data reliability | Generated validation rules, grounding checks, reconciliation, retry, and truncation logic | Reviewed the first implementation, identified missing reliability controls, requested the necessary improvements, and checked their behavior | 28 unit tests and live reconciliation test |
| Automated testing and evaluation | Generated tests, evaluation scripts, scale scripts, and a synthetic data generator | Executed them against the running project, investigated failures, and supplied actual execution output for analysis | Test output and evaluation result files |
| Evaluation dataset and labels | Generated evaluation labels from receipt images | Selected the Kaggle receipt dataset, manually reviewed and corrected the generated labels, and converted them into the required project schema | Manual label review and evaluation execution |
| LLM provider integration | Rewrote the extraction service for the Gemini REST API | Decided to use Gemini to avoid paid API credit, configured the provider, and verified the integration | End-to-end testing and evaluation |
| Debugging and correction | Suggested fixes for reported issues | Ran the application, identified compiler/runtime/test failures, supplied the relevant error output, reviewed proposed corrections, and re-ran the affected checks | Successful builds, tests, and live API checks |
| Security improvements | Generated Helmet, CORS, and rate-limiting changes | Revisited the assignment's security requirement, requested hardening after identifying the initial gap, applied the changes, and re-tested the application | Unit tests, end-to-end tests, and response headers |
| Documentation and reporting | Drafted documentation from project code and supplied results | Supplied actual outputs, measurements, and screenshots; reviewed the documentation and checked reported figures against the result files | Comparison with repository evaluation outputs |

## 4. Technical Decisions and Engineering Ownership

I reviewed and made or approved the following decisions during development.

| Decision | Responsibility | Reason / Context |
|---|---|---|
| Follow the assignment's technology requirements strictly | Author | Ensured the implementation followed the required stack |
| Request the project folder structure before generating implementation code | Author | Established the project organization before implementation |
| Use Gemini as the runtime extraction provider instead of Claude | Author | Avoided depending on paid API credit |
| Select receipt images from Kaggle for evaluation | Author | Chose a public dataset for testing |
| Manually review and correct AI-generated evaluation labels | Author | Reduced the risk of using incorrect reference labels |
| Identify missing validation and reliability controls in the first implementation | Author | Follow-up reviews exposed gaps that needed to be addressed |
| Request grounding checks, JSON retry, truncation warnings, and reconciliation improvements | Author | Improved reliability beyond the initial implementation |
| Request additional PDF/Excel evaluation and a 1,000-page scale test | Author | Expanded the evaluation coverage |
| Request security hardening after reviewing the assignment requirement | Author | Addressed the initial omission of security controls |
| Keep uncertain fields under manual review | Author accepted an AI recommendation | Avoided silently accepting uncertain extraction results |
| Report limitations and unverified claims openly | Author | Maintained transparency in the README and evaluation report |

Some architectural choices, including the separation of the Python OCR service from the NestJS backend and the use of PostgreSQL with Qdrant, were initially proposed by AI and accepted after considering the assignment requirements.

## 5. Prompting and Development Workflow

### 5.1 Runtime Invoice Extraction Prompt

The application sends the following system prompt to the Gemini API for invoice extraction.

File: `backend/src/extraction.service.ts`

Configuration:
- Temperature: `0`
- Response format: `application/json`
- Input: Extracted document text, preceded by `Document text:`

```text
You extract invoice data from raw document text. The text may come from OCR and contain noise, or from spreadsheets (cells separated by " | ").
Return ONLY a JSON object, no markdown, in this exact shape:
{"invoices":[{"invoice_number":string|null,"invoice_date":"YYYY-MM-DD"|null,"supplier_name":string|null,"customer_name":string|null,"subtotal":number|null,"tax":number|null,"total":number|null,"currency":string|null,"line_items":[{"description":string|null,"quantity":number|null,"unit_price":number|null,"amount":number|null}],"confidence":number,"uncertain_fields":[string]}]}
Rules:
- NEVER invent, guess or calculate values that are not in the text. If a value is missing or you are not sure, use null.
- Put the names of fields you are unsure about (blurry OCR, ambiguous) in "uncertain_fields" and lower "confidence" (0 to 1).
- Numbers must be plain numbers: no currency symbols, no thousand separators.
- Dates must be ISO YYYY-MM-DD; if the date is ambiguous or cannot be converted with certainty, use null and add it to uncertain_fields.
- currency must be a 3-letter ISO 4217 code only if clearly stated (e.g. "$" alone is ambiguous -> null unless the document makes it clear).
- Return one object per distinct invoice. If the text contains no invoice, return {"invoices":[]}.
```

I reviewed the extraction requirements and used this prompt as part of the system's structured-output and uncertainty-handling workflow.

Additional processing is handled outside the LLM:
- Documents are split into sections of at most 12,000 characters.
- `normalize.ts` converts number formats and turns unreadable values into `null`.
- A grounding check flags amounts, invoice numbers, and suppliers that cannot be found in the source text.
- Rate-limit errors are retried with waiting.
- Empty, non-JSON, or incorrectly shaped responses are retried once.
- After a second failure, the job fails and the queue handles the retry.

### 5.2 Development Workflow and Prompt Summary

The development conversation was conducted in romanized Bengali. The following table summarizes the main stages; these are summaries, not verbatim prompt quotations.

| Stage | My Objective and Actions | AI Assistance / Outcome |
|---|---|---|
| 1. Requirement analysis | Supplied the assignment and checked whether all seven tasks could be completed within its constraints | Received an initial feasibility assessment and proposed technology stack |
| 2. Project planning | Required strict adherence to the assignment's technologies and requested the folder structure before implementation | Received the proposed project structure and implementation plan |
| 3. Initial implementation | Directed the implementation according to the required technologies and project organization | Received the initial Next.js, NestJS, Python OCR, PostgreSQL, Qdrant, and LLM integration code |
| 4. Requirement verification | Repeatedly checked whether the implementation actually satisfied the assignment and whether all tasks were complete | Identified gaps including missing grounding checks, JSON retry, truncation handling, and incomplete cross-verification |
| 5. Environment setup | Requested installation, build, execution, testing, and `.gitignore` guidance; then ran the project in my environment | Received setup instructions and troubleshooting guidance |
| 6. Dataset selection | Considered the available evaluation dataset options and selected receipt images from Kaggle | Received guidance on dataset preparation |
| 7. Runtime provider selection | Decided to avoid paid API credit and use a free runtime provider | Received a Gemini REST API implementation |
| 8. Debugging | Ran builds and tests, supplied compiler errors, Docker output, failing tests, and API responses, and checked the corrections | Received fixes for TypeScript configuration, Qdrant client compatibility, e2e test types, retry status, and CSV parsing |
| 9. Evaluation | Ran evaluation, investigated label-format issues, and reviewed accuracy, execution time, and success-rate results | Received evaluation adjustments and analysis indicating that many extraction errors originated in OCR text |
| 10. Reliability improvements | Requested missing cross-verification, grounding, JSON retry, truncation warnings, PDF/Excel evaluation, `.xls` handling, and a 1,000-page test | Received additional implementation code, tests, and evaluation utilities |
| 11. Security review | Revisited the assignment's security requirement and requested improvements after identifying missing controls | Received Helmet, restricted CORS, rate limiting, and localhost-only OCR service port configuration |
| 12. Final verification and documentation | Re-ran the relevant checks, supplied actual outputs and screenshots, reviewed the reported figures, and checked the documentation | Received documentation drafts based on the implementation and supplied results |

## 6. Verification, Debugging, and Quality Controls

### 6.1 Verification Approach

I used an execution-based verification process rather than relying only on AI-generated explanations.

The process included:

1. Building and running the project in my development environment.
2. Checking compiler, Docker, runtime, and API errors.
3. Providing actual error output when an implementation failed.
4. Reviewing proposed code changes, including `git diff` for relevant OCR changes.
5. Re-running affected builds and tests after corrections.
6. Running the evaluation against the selected dataset.
7. Checking reported measurements against actual result files.
8. Reviewing the remaining limitations before submission.

The reported measurements in the repository are based on executions performed in my environment. They are not values generated solely by an AI assistant.

### 6.2 Application-Level Reliability Controls

| Control | Implementation |
|---|---|
| Missing or uncertain values are not guessed | Runtime extraction prompt |
| Unreadable or ambiguous values become `null` | `normalize.ts` |
| Values not supported by source text are flagged | `grounding.ts` (`NOT_IN_SOURCE`) |
| Deterministic validation is separated from LLM output | `rules.ts`, `validation.service.ts`, `reconcile.ts` |
| Uncertain model fields trigger manual review | `UNCERTAIN_FIELDS`, `LOW_CONFIDENCE` |
| Users can correct and approve extracted values | Web interface |

### 6.3 Issues Identified During Execution and Review

The following issues were identified while running or reviewing the initial implementation.

| Issue | How It Was Identified | Resulting Action |
|---|---|---|
| CSV parser silently dropped rows containing more columns than the first row, causing missing totals | Live API check | Parser correction |
| A document was marked `failed` before the queue retried it, inflating the failure rate | Evaluation run | Retry-status correction |
| Qdrant client call used a method unavailable in the installed version | Compiler | Compatibility fix |
| Type error in the e2e test helper | Compiler | Test-helper correction |
| OCR preprocessing with 6x upscaling and binarization misread a character | OCR test | Upscaling capped at 3x |
| Long documents were silently cut at the analysis limit | Review of the first implementation | Truncation warning added |
| Security and authentication requirements were initially treated as out of scope | Re-reading the assignment | Security hardening requested and applied |

The initial implementation was not treated as complete merely because an AI assistant described it as complete. I repeatedly questioned those claims and requested clarification of what was actually implemented and what remained unverified.

## 7. Data Handling and Privacy

- Uploaded documents are processed locally except that extracted document text is sent to the Gemini API. Original images and files are not sent.
- With a free API key, Google may use submitted data to improve its products. Confidential documents should therefore not be processed using a free-tier key.
- Embeddings are computed locally using `all-MiniLM-L6-v2`; semantic-search embedding data is not sent to an external embedding API.
- The Gemini API key is read from `.env`, which is excluded through `.gitignore`, and is used on the server side.
- Receipt images used for evaluation are third-party data obtained from Kaggle.
- Evaluation labels were initially generated with AI assistance, then manually checked and corrected. They may still contain errors.

## 8. Limitations and Transparency

- A substantial portion of the initial source code, tests, evaluation utilities, and documentation was generated with AI assistance.
- The evaluation labels also involved AI assistance and manual review; they should not be considered independently verified ground truth.
- The tests and evaluation scripts helped identify real defects, but they do not constitute an independent external audit.
- The development prompt history presented here is summarized in English rather than reproduced verbatim. The complete conversations can be provided if requested.
- The exact model versions of the development chat assistants were not recorded.
- The runtime model is configurable through `GEMINI_MODEL`; evaluation results correspond to the model configured during the respective runs.
- Some implementation decisions originated from AI recommendations and were accepted after review. They are not represented as entirely original architectural decisions by the author.

## 9. Final Responsibility Statement

I take responsibility for the submitted project, its configuration, the integration and execution of its components, the technical decisions I made or accepted, the verification work I performed, and the results reported from my environment.

AI assistants provided substantial implementation support, but their generated output was reviewed through actual builds, tests, runtime checks, debugging, and evaluation. I identified gaps in the initial implementation, directed additional work to address them, and checked the resulting changes.

This disclosure is intended to distinguish clearly between **AI-assisted code generation and my own engineering responsibilities** throughout the development and verification process.
