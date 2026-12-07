import { NextResponse } from "next/server";
import { z } from "zod";
import { connect } from "@/lib/db/connection";
import { ComplaintModel } from "@/lib/db/models/complaint";
import { AssignmentModel } from "@/lib/db/models/assignment";
import { NotificationModel } from "@/lib/db/models/notification";
import { getServerSession, authorizeRole } from "@/lib/auth/dal";
import { publishToChannel } from "@/lib/realtime/ably";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const cancelSchema = z.object({
  complaintId: z.string().min(1),
  expectedVersion: z.number().int().min(0),
});

function isValidObjectId(value: string): boolean {
  return /^[a-fA-F0-9]{24}$/.test(value);
}

function badRequest(code: string, message: string, status: number) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "content-type": "application/json" } },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  await connect();

  const session = await getServerSession();
  if (!session) return badRequest("unauthenticated", "Authentication required", 401);
  if (!authorizeRole(session, "dicht_admin")) return badRequest("forbidden", "Admin access required", 403);

  let body: unknown;
  try { body = await request.json(); } catch { body = {}; }
  const validated = cancelSchema.safeParse(body);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    return badRequest("invalid_input", issue?.message ?? "Invalid input", 422);
  }

  const { complaintId, expectedVersion } = validated.data;
  if (!isValidObjectId(complaintId)) return badRequest("invalid_input", "complaintId is not valid", 422);

  const updated = await ComplaintModel.findOneAndUpdate(
    { _id: complaintId, __v: expectedVersion },
    { $inc: { __v: 1 } },
    { new: true },
  );
  if (!updated) {
    const current = await ComplaintModel.findOne({ _id: complaintId }).lean();
    if (!current) return badRequest("not_found", "Complaint not found", 404);
    return NextResponse.json(
      { error: { code: "stale_write", message: "Version mismatch. Please refresh and try again." } },
      { status: 409, headers: { "content-type": "application/json" } },
    );
  }

  const assignment = await AssignmentModel.findOne({ complaintId })
    .sort({ assignedAt: -1 })
    .lean();

  if (assignment) {
    await AssignmentModel.updateOne(
      { _id: assignment._id },
      { $set: { cancelledAt: new Date() } },
    );

    await NotificationModel.create({
      complaintId,
      recipientId: assignment.assignedToTechId,
      type: "status",
      message: `${session.user.name} cancelled your assignment for this complaint`,
      read: false,
    });

    try {
      await publishToChannel({
        channelName: `user:${String(assignment.assignedToTechId)}`,
        eventName: "assignment_cancelled",
        data: { complaintId },
      });
    } catch { /* best effort */ }
  }

  try {
    await publishToChannel({
      channelName: "admin:queue",
      eventName: "assignment",
      data: { complaintId, cancelled: true },
    });
  } catch { /* best effort */ }

  return NextResponse.json({ data: { ok: true } }, { status: 200, headers: { "content-type": "application/json" } });
}
