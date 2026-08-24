# Strapi 5.46.1+ regression — custom GraphQL resolvers drop `draftAndPublish` relations

## TL;DR

In a custom GraphQL resolver that returns a raw `strapi.documents(...)` result, any relation whose target content type has `draftAndPublish: true` comes back as `null` — even when the related entry exists **and is published**. Relations to `draftAndPublish: false` targets on the **same custom resolver** resolve correctly. The built-in `articles` / `article(documentId)` resolvers on the **same request** return the same DP relation populated.

The divergence between built-in and custom resolvers on the same request, on the same article, is the smoking gun.

## Confirmed versions

Tested end-to-end via the admin UI on this repro repo:

| Version   | Custom resolver → DP relation (`author`) | Custom resolver → non-DP relation (`category`) | Built-in `articles` |
|---        |---                                       |---                                             |---                  |
| `5.46.0`  | ✅ populated                             | ✅ populated                                    | ✅ populated        |
| `5.46.1`  | ❌ `null`                                | ✅ populated                                    | ✅ populated        |
| `5.49.0`  | ❌ `null`                                | ✅ populated                                    | ✅ populated        |
| `5.52.1`  | ❌ `null`                                | ✅ populated                                    | ✅ populated        |

Latest verified: **5.52.1** (current at time of filing).

Suspected root cause: [#22163](https://github.com/strapi/strapi/pull/22163) (v5.46.1) changed `packages/plugins/graphql/server/src/services/builders/resolvers/association.ts` so populated relations inherit `publicationState: 'published'` from a synthetic parent context. When the parent comes from a **custom resolver** (rather than a built-in query), that inherited state filters out every row on a DP target, so the relation resolves to `null`.

## The setup

Three content types, two many-to-one relations, two custom resolvers.

| Content type | `draftAndPublish` |
|---           |---                |
| `Article`    | `true`            |
| `Author`     | `true` (flipped from the starter default — this is what makes the bug visible) |
| `Category`   | `false`           |

Relations on `Article`:
- `author` → `Author` (manyToOne) — **DP target, breaks**
- `category` → `Category` (manyToOne) — **non-DP target, works**

Custom resolvers in `src/index.ts`:

```ts
const ArticleExtension = {
  typeDefs: /* GraphQL */ `
    type ArticleResponse { data: [Article] }
    type Query {
      ArticlesData(documentId: ID!): Article
      AllArticles: ArticleResponse
    }
  `,
  resolvers: {
    Query: {
      // No populate arg at all — bug still fires
      ArticlesData: async (_p, args: { documentId: string }) =>
        strapi.documents("api::article.article")
          .findFirst({ filters: { documentId: args.documentId } }),

      // Explicit populate — bug still fires
      AllArticles: async () => {
        const data = await strapi.documents("api::article.article")
          .findMany({ populate: { author: true, category: true } });
        return { data };
      },
    },
  },
};
```

Both resolver shapes fail identically. This shows the bug is **not** about the `populate` argument — it's about how the GraphQL layer resolves relation fields when the parent object came from a custom resolver.

## Steps to reproduce

```sh
# 1. Fresh install — pins are exact (no caret) so npm cannot resolve past 5.52.1
npm install

# 2. Start Strapi
npm run develop
```

In the admin (`http://localhost:1337/admin`):

1. Create a first admin user if prompted.
2. **Content Manager → Author** — create one author (e.g. `Alice`) and **publish** it.
3. **Content Manager → Category** — create one category (e.g. `News`) and save it.
4. **Content Manager → Article** — create an article, set `author = Alice`, set `category = News`, and **publish** it. Note its `documentId`.

Then open the GraphQL playground at `http://localhost:1337/graphql` and run the query below (substitute the article's `documentId`).

## The query

```graphql
query Repro($documentId: ID!) {
  # CONTROL — built-in list resolver — both relations populate
  articles {
    documentId
    title
    author   { documentId name }   # populated ✅
    category { documentId name }   # populated ✅
  }

  # CONTROL — built-in single resolver — both relations populate
  article(documentId: $documentId) {
    documentId
    title
    author   { documentId name }   # populated ✅
    category { documentId name }   # populated ✅
  }

  # REPRO A — custom resolver, no populate arg, returns findFirst() result
  ArticlesData(documentId: $documentId) {
    documentId
    title
    author   { documentId name }   # null ❌   (DP target)
    category { documentId name }   # populated ✅ (non-DP target)
  }

  # REPRO B — custom resolver, explicit populate, returns findMany() result
  AllArticles {
    data {
      documentId
      title
      author   { documentId name } # null ❌   (DP target)
      category { documentId name } # populated ✅ (non-DP target)
    }
  }
}
```

## Expected vs observed

- **Expected:** all four resolvers return the same `author` and `category` for a given article. The `author` is published; the built-in `articles` / `article` queries prove it's reachable.
- **Observed (5.46.1 → 5.52.1):** `author` is `null` on every article returned by `ArticlesData` and `AllArticles`. `category` (non-DP target) resolves correctly on all four. The built-in resolvers return `author` populated on the same request.

## Notes for reviewers

- This does **not** reproduce on a vanilla Strapi that only uses the auto-generated GraphQL queries — you must define a custom resolver that returns `strapi.documents(...)` results directly (either shape — `findFirst` or `findMany`, with or without `populate`).

## Repro repo layout

```
src/
  api/
    article/  content-types/article/schema.json     # draftAndPublish: true
    author/   content-types/author/schema.json      # draftAndPublish: true  ← flipped from starter default
    category/ content-types/category/schema.json    # draftAndPublish: false
  index.ts                                          # ArticlesData + AllArticles custom resolvers
package.json                                        # all @strapi/* pinned exactly to 5.52.1
```
