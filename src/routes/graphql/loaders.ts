import DataLoader from 'dataloader';
import { parseResolveInfo, ResolveTree } from 'graphql-parse-resolve-info';
import { GraphQLResolveInfo } from 'graphql';
import { PrismaClient } from '@prisma/client';

interface Context {
  prisma: PrismaClient;
  loaders: {
    users: UserLoader;
    posts: PostLoader;
    profiles: ProfileLoader;
    memberTypes: MemberTypeLoader;
    userSubscribedTo: UserSubscribedToLoader;
    subscribedToUser: SubscribedToUserLoader;
  };
}

interface UserLoaderContext extends Context {
  info?: GraphQLResolveInfo;
}

// User Loader
class UserLoader {
  private loader: DataLoader<string, any>;
  private allUsersLoader: DataLoader<string, any[]>;

  constructor(prisma: PrismaClient) {
    this.loader = new DataLoader(async (ids: readonly string[]) => {
      const users = await prisma.user.findMany({
        where: {
          id: { in: [...ids] },
        },
      });
      const userMap = new Map(users.map((user) => [user.id, user]));
      return ids.map((id) => userMap.get(id) || null);
    });

    this.allUsersLoader = new DataLoader(async () => {
      const users = await prisma.user.findMany();
      return [users];
    });
  }

  async load(id: string, context: UserLoaderContext): Promise<any> {
    return this.loader.load(id);
  }

  async loadAll(context: UserLoaderContext): Promise<any[]> {
    // Check if we need subs relations
    let needsUserSubscribedTo = false;
    let needsSubscribedToUser = false;
    
    if (context.info) {
      const parsedInfo = parseResolveInfo(context.info) as ResolveTree;
      const usersField = parsedInfo?.fieldsByTypeName?.RootQueryType?.users;
      
      if (usersField) {
        // Check if userSubscribedTo or subscribedToUser fields are requested
        // The structure is: fieldsByTypeName[typeName][fieldName]
        const userFields = usersField.fieldsByTypeName?.User;
        if (userFields) {
          // Check if the fields exist in the parsed info
          needsUserSubscribedTo = 'userSubscribedTo' in userFields;
          needsSubscribedToUser = 'subscribedToUser' in userFields;
        }
      }
    }
    
    if (needsUserSubscribedTo || needsSubscribedToUser) {
      // Pre-load users with subs relations
      const usersWithSubs = await context.prisma.user.findMany({
        include: {
          userSubscribedTo: needsUserSubscribedTo,
          subscribedToUser: needsSubscribedToUser,
        },
      });
      
      // Prime the cache
      usersWithSubs.forEach((user) => {
        this.loader.prime(user.id, user);
      });
      
      return usersWithSubs;
    }
    
    // Load all users without subs
    const users = await this.allUsersLoader.load('all');
    
    // Prime the cache with all users
    users[0].forEach((user: any) => {
      this.loader.prime(user.id, user);
    });
    
    return users[0];
  }

  clear(id: string): void {
    this.loader.clear(id);
  }

  clearAll(): void {
    this.loader.clearAll();
    this.allUsersLoader.clearAll();
  }
}

// Post Loader
class PostLoader {
  private loader: DataLoader<string, any>;
  private byAuthorLoader: DataLoader<string, any[]>;
  private allLoader: DataLoader<string, any[]>;

  constructor(prisma: PrismaClient) {
    this.loader = new DataLoader(async (ids: readonly string[]) => {
      const posts = await prisma.post.findMany({
        where: {
          id: { in: [...ids] },
        },
      });
      const postMap = new Map(posts.map((post) => [post.id, post]));
      return ids.map((id) => postMap.get(id) || null);
    });

    this.byAuthorLoader = new DataLoader(async (authorIds: readonly string[]) => {
      const posts = await prisma.post.findMany({
        where: {
          authorId: { in: [...authorIds] },
        },
      });
      const postsByAuthor = new Map<string, any[]>();
      authorIds.forEach((authorId) => {
        postsByAuthor.set(authorId, []);
      });
      posts.forEach((post) => {
        const existing = postsByAuthor.get(post.authorId) || [];
        existing.push(post);
        postsByAuthor.set(post.authorId, existing);
      });
      return authorIds.map((authorId) => postsByAuthor.get(authorId) || []);
    });

    this.allLoader = new DataLoader(async () => {
      const posts = await prisma.post.findMany();
      return [posts];
    });
  }

  async load(id: string): Promise<any> {
    return this.loader.load(id);
  }

  async loadByAuthorId(authorId: string): Promise<any[]> {
    return this.byAuthorLoader.load(authorId);
  }

  async loadAll(): Promise<any[]> {
    const result = await this.allLoader.load('all');
    return result[0];
  }

  clear(id: string): void {
    this.loader.clear(id);
  }
}

// Profile Loader
class ProfileLoader {
  private loader: DataLoader<string, any>;
  private byUserIdLoader: DataLoader<string, any>;
  private allLoader: DataLoader<string, any[]>;

  constructor(prisma: PrismaClient) {
    this.loader = new DataLoader(async (ids: readonly string[]) => {
      const profiles = await prisma.profile.findMany({
        where: {
          id: { in: [...ids] },
        },
        include: {
          memberType: true,
        },
      });
      const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));
      return ids.map((id) => profileMap.get(id) || null);
    });

    this.byUserIdLoader = new DataLoader(async (userIds: readonly string[]) => {
      const profiles = await prisma.profile.findMany({
        where: {
          userId: { in: [...userIds] },
        },
        include: {
          memberType: true,
        },
      });
      const profileMap = new Map(profiles.map((profile) => [profile.userId, profile]));
      return userIds.map((userId) => profileMap.get(userId) || null);
    });

    this.allLoader = new DataLoader(async () => {
      const profiles = await prisma.profile.findMany({
        include: {
          memberType: true,
        },
      });
      return [profiles];
    });
  }

  async load(id: string): Promise<any> {
    return this.loader.load(id);
  }

  async loadByUserId(userId: string): Promise<any> {
    return this.byUserIdLoader.load(userId);
  }

  async loadAll(): Promise<any[]> {
    const result = await this.allLoader.load('all');
    return result[0];
  }

  clear(id: string): void {
    this.loader.clear(id);
  }
}

// MemberType Loader
class MemberTypeLoader {
  private loader: DataLoader<string, any>;
  private allLoader: DataLoader<string, any[]>;

  constructor(prisma: PrismaClient) {
    this.loader = new DataLoader(async (ids: readonly string[]) => {
      const memberTypes = await prisma.memberType.findMany({
        where: {
          id: { in: [...ids] },
        },
      });
      const memberTypeMap = new Map(memberTypes.map((mt) => [mt.id, mt]));
      return ids.map((id) => memberTypeMap.get(id) || null);
    });

    this.allLoader = new DataLoader(async () => {
      const memberTypes = await prisma.memberType.findMany();
      return [memberTypes];
    });
  }

  async load(id: string): Promise<any> {
    return this.loader.load(id);
  }

  async loadAll(): Promise<any[]> {
    const result = await this.allLoader.load('all');
    return result[0];
  }

  clear(id: string): void {
    this.loader.clear(id);
  }
}

// UserSubscribedTo Loader
class UserSubscribedToLoader {
  private loader: DataLoader<string, any[]>;

  constructor(prisma: PrismaClient) {
    this.loader = new DataLoader(async (userIds: readonly string[]) => {
      const subscriptions = await prisma.subscribersOnAuthors.findMany({
        where: {
          subscriberId: { in: [...userIds] },
        },
        include: {
          author: true,
        },
      });
      
      const userSubsMap = new Map<string, any[]>();
      userIds.forEach((userId) => {
        userSubsMap.set(userId, []);
      });
      
      subscriptions.forEach((sub) => {
        const existing = userSubsMap.get(sub.subscriberId) || [];
        existing.push(sub.author);
        userSubsMap.set(sub.subscriberId, existing);
      });
      
      return userIds.map((userId) => userSubsMap.get(userId) || []);
    });
  }

  async load(userId: string): Promise<any[]> {
    return this.loader.load(userId);
  }

  clear(userId: string): void {
    this.loader.clear(userId);
  }
}

// SubscribedToUser Loader
class SubscribedToUserLoader {
  private loader: DataLoader<string, any[]>;

  constructor(prisma: PrismaClient) {
    this.loader = new DataLoader(async (userIds: readonly string[]) => {
      const subscriptions = await prisma.subscribersOnAuthors.findMany({
        where: {
          authorId: { in: [...userIds] },
        },
        include: {
          subscriber: true,
        },
      });
      
      const userSubsMap = new Map<string, any[]>();
      userIds.forEach((userId) => {
        userSubsMap.set(userId, []);
      });
      
      subscriptions.forEach((sub) => {
        const existing = userSubsMap.get(sub.authorId) || [];
        existing.push(sub.subscriber);
        userSubsMap.set(sub.authorId, existing);
      });
      
      return userIds.map((userId) => userSubsMap.get(userId) || []);
    });
  }

  async load(userId: string): Promise<any[]> {
    return this.loader.load(userId);
  }

  clear(userId: string): void {
    this.loader.clear(userId);
  }
}

export function createLoaders(prisma: PrismaClient) {
  return {
    users: new UserLoader(prisma),
    posts: new PostLoader(prisma),
    profiles: new ProfileLoader(prisma),
    memberTypes: new MemberTypeLoader(prisma),
    userSubscribedTo: new UserSubscribedToLoader(prisma),
    subscribedToUser: new SubscribedToUserLoader(prisma),
  };
}

