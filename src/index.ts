// import type { Core } from '@strapi/strapi';

// Repro for Strapi 5.46.1+ regression: custom GraphQL resolvers that call
// strapi.documents(...).findMany({ populate }) return `null` (or empty) for
// relations to draftAndPublish content types, even when the related published
// entries exist in the DB.
//
// Two resolvers below:
//   - ArticlesData
//   - AllArticles    
//
// Combined with `author.draftAndPublish: true` in the schema, this should
// exhibit `author: null` on every article returned by AllArticles even
// though both article and author are published.
const ArticleExtension = {
  typeDefs: /* GraphQL */ `
    type ArticleResponse {
      data: [Article]
    }
    type Query {
      ArticlesData(documentId: ID!): Article
      AllArticles: ArticleResponse
    }
  `,
  resolvers: {
    Query: {
      ArticlesData: async (_parent: unknown, args: { documentId: string }) => {
        const data = await strapi
          .documents("api::article.article")
          .findFirst({ filters: { documentId: args.documentId } });
        return data;
      },
      AllArticles: async () => {
        const data = await strapi
          .documents("api::article.article")
          .findMany({ populate: { author: true, category: true } });
        return { data };
      },
    },
  },
};

export default {
  register() {
    const graphqlExtensionService = strapi
      .plugin("graphql")
      .service("extension");

    graphqlExtensionService.use(() => ArticleExtension);
  },

  bootstrap() {},
};
