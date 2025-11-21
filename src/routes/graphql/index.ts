import { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { createGqlResponseSchema, gqlResponseSchema } from './schemas.js';
import { graphql } from 'graphql';
import depthLimit from 'graphql-depth-limit';
import { schema } from './schema.js';
import { createLoaders } from './loaders.js';

const plugin: FastifyPluginAsyncTypebox = async (fastify) => {
  const { prisma } = fastify;

  fastify.route({
    url: '/',
    method: 'POST',
    schema: {
      ...createGqlResponseSchema,
      response: {
        200: gqlResponseSchema,
      },
    },
    async handler(req) {
      const { query, variables } = req.body;

      // Create loaders per request
      const loaders = createLoaders(prisma);

      // Execute GraphQL query with depth limit validation
      const result = await graphql({
        schema,
        source: query,
        variableValues: variables,
        contextValue: {
          prisma,
          loaders,
        },
        validationRules: [depthLimit(5)],
      });

      return result;
    },
  });
};

export default plugin;
