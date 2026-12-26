# Google Research MCP Server

> **Stops working on January 1, 2027.** This server uses Google's Custom Search JSON API, which
> [Google is shutting down on that date](https://developers.google.com/custom-search/v1/overview)
> and has closed to new customers. Use [deep-search-mcp](https://github.com/thejusdutt/deep-search-mcp)
> instead; it gets its results from Serper.

An MCP server that researches a topic with many Google searches: it splits the topic into aspects, searches them in parallel, fetches the pages, scores the sources and returns one report with numbered citations.

[![npm version](https://badge.fury.io/js/google-research-mcp.svg)](https://www.npmjs.com/package/google-research-mcp)

**Which one to use:** for plain web search use [deep-search-mcp](https://github.com/thejusdutt/deep-search-mcp). Use this server for one report from many searches, [google-search-mcp](https://github.com/thejusdutt/google-search-mcp) for single searches with the same Google credentials, and [kiro-research-mcp](https://github.com/thejusdutt/kiro-research-mcp) for Tavily search with sessions and citations.

## How It Works

The steps follow the outline of [Anthropic's multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system), but this server is plain code. **No language model runs in it.** The report is collected page text; the model that calls the tool reads it and draws the conclusions.

1. **Plan** - The topic is combined with a fixed list of aspects (see [Depth Levels](#depth-levels)).
2. **Search** - Each aspect gets a "subagent": an async function that runs 2-5 searches from query templates and fetches the pages. 2-4 aspects run in parallel per iteration.
3. **Evaluate** - A coverage score counts aspects searched, primary and authoritative domains, and amount of text. It does not judge the content.
4. **Repeat** - Aspects with no or few sources are searched again until the score reaches the threshold or the iteration limit is reached.
5. **Report** - Sources are numbered by quality score. An inline marker such as [1] is added where a sentence names the source's domain or title.

Sessions are kept in memory and are lost when the server stops.

Only public http(s) addresses are fetched, checked on every redirect, with limits of 30 s and 5 MB per page. PDFs and other binary files are skipped.

## Tools

| Tool | Description |
|------|-------------|
| `google_research` | Full research on a topic: all steps above, one report |
| `deep_search` | Search + fetch full content (web, news or image URLs) |
| `deep_search_news` | News-specific deep search |
| `fetch_page` | Fetch single page content |
| `google_search` | Simple search (snippets only) |
| `web_search` | Search with quality scoring |
| `research_session` | Manual session management |
| `run_subagent` | Search one aspect in a session |
| `evaluate_coverage` | Check coverage and gaps |
| `add_source` | Add source to session |
| `get_citations` | Format citations |

## Installation

```json
{
  "mcpServers": {
    "google-research": {
      "command": "npx",
      "args": ["-y", "google-research-mcp"],
      "env": {
        "GOOGLE_API_KEY": "your-api-key",
        "GOOGLE_CX": "your-search-engine-id"
      }
    }
  }
}
```

## Prerequisites

### 1. Google API Key
1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Enable **"Custom Search API"**
3. Create an API Key

### 2. Search Engine ID (CX)
1. Go to [Programmable Search Engine](https://programmablesearchengine.google.com)
2. Create engine with **"Search the entire web"**
3. Copy the Search Engine ID

## Usage Examples

### Full Research

```
"Research quantum computing with comprehensive depth"
```

This plans 11 aspects, searches 3-4 of them per iteration, and stops at 90% coverage or after 4 iterations. It can use many Custom Search API queries, so check your daily quota.

### Manual Control

```javascript
// Create session
research_session({ action: "create", topic: "AI safety", depth: "moderate" })

// Search specific aspects
run_subagent({ sessionId: "rs_xxx", aspect: "AI alignment techniques" })
run_subagent({ sessionId: "rs_xxx", aspect: "AI safety research organizations" })

// Check coverage
evaluate_coverage({ sessionId: "rs_xxx" })

// Generate final report
research_session({ action: "complete", sessionId: "rs_xxx" })
```

## Depth Levels

| Depth | Iterations | Aspects | Coverage Threshold | Min Sources/Aspect |
|-------|------------|---------|-------------------|-------------------|
| basic | 2 | 2 | 60% | 2 |
| moderate | 3 | 5 | 75% | 3 |
| comprehensive | 4 | 11 | 90% | 5 |

## Source Quality Scoring

Scored by domain, with rules of this server:

| Score | Tier | Examples |
|-------|------|----------|
| 10 | Primary | .gov, .edu, arxiv, nature.com, PubMed, official docs |
| 8-9 | Authoritative | Wikipedia, Reuters, BBC, NYT, WSJ |
| 7 | Quality | Stack Overflow, TechCrunch, Wired |
| 5-6 | General | Medium, Dev.to, Substack |
| 1-4 | Low | Pinterest, Facebook, Twitter (deprioritized) |

## Changelog

### v2.0.1
- Private, local and cloud metadata addresses are no longer fetched
- Time and size limits per page; hostile HTML no longer blocks the server
- `search_type: "images"` works in `deep_search`
- Reports keep their line breaks
- Corrected claims: the server runs no language model

### v2.0.0
- **NEW: Parallel workers** for different aspects
- **NEW: Evaluation** between iterations
- **NEW: Adaptive stopping** by coverage score
- **NEW: Aspect-based decomposition** - Topics broken into researchable aspects
- **NEW: Session memory** across iterations
- **NEW: Citation numbers** with inline markers
- **NEW: `run_subagent` tool** - Search one aspect
- **NEW: `evaluate_coverage` tool** - Check coverage and gaps
- **NEW: `deep_search_news` tool** - News-specific deep search
- Improved report generation with subagent reports
- Full iteration history tracking

### v1.2.0 - Deep Research Edition
- Full page content fetching
- Readability-style extraction
- Source quality scoring

### v1.0.0
- Initial release

## License

MIT
