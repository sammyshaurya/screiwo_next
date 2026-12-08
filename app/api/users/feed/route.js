import { connectdb } from "@/app/lib/db";
import { auth } from "@clerk/nextjs/server";
import Feed from "@/app/models/Feed.model";
import Posts from "@/app/models/Posts.model";
import { hydratePostSummaries, POST_SUMMARY_PROJECTION } from "@/app/lib/postData";

const MAX_LIMIT = 50;

/**
 * The viewer's following feed, newest first.
 * Without `page`, returns the whole feed as an array (what the web app reads).
 * With `page` (and optional `limit`), returns `{ success, posts, pagination }`.
 */
export const GET = async (req) => {
  try {
    await connectdb();
    const { userId } = await auth();

    if (!userId) {
      return Response.json({ message: "Unauthorized access." }, { status: 401 });
    }

    const searchParams = req?.nextUrl?.searchParams;
    const pageParam = searchParams?.get("page");
    const paged = pageParam !== null && pageParam !== undefined;
    const page = Math.max(1, parseInt(pageParam || "1", 10) || 1);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(searchParams?.get("limit") || "10", 10) || 10));

    const feedDocument = await Feed.findOne({ userid: userId }).lean();
    const feedItems = feedDocument?.items || [];
    // Back-fills on follow can repeat a post; keep its newest position only.
    const seen = new Set();
    const allPostIds = feedItems
      .map((item) => item.postId)
      .filter(Boolean)
      .filter((postId) => {
        const key = postId.toString();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    const orderedPostIds = paged ? allPostIds.slice((page - 1) * limit, page * limit) : allPostIds;
    const posts = orderedPostIds.length > 0
      ? await Posts.find(
          { _id: { $in: orderedPostIds }, isDeleted: { $ne: true } },
          POST_SUMMARY_PROJECTION
        ).lean()
      : [];

    const postMap = new Map(posts.map((post) => [post._id.toString(), post]));
    const orderedPosts = orderedPostIds
      .map((postId) => postMap.get(postId.toString()))
      .filter(Boolean);
    const hydratedFeed = await hydratePostSummaries(orderedPosts, { viewerId: userId });

    if (!paged) {
      return Response.json(hydratedFeed, { status: 200 });
    }

    return Response.json(
      {
        success: true,
        posts: hydratedFeed,
        pagination: {
          page,
          limit,
          total: allPostIds.length,
          pages: Math.ceil(allPostIds.length / limit),
        },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Error fetching posts:", error);
    return Response.json({ error: "Internal Server Error", details: error.message }, { status: 500 });
  }
};
