import { prisma } from "@/lib/prisma";

export type CapturedPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
};

export async function completePaidRegistration(payment: CapturedPayment) {
  if (payment.status !== "captured") throw new Error("PAYMENT_NOT_CAPTURED");
  return prisma.$transaction(async (tx) => {
    const attempt = await tx.registrationPaymentOrder.findUnique({ where: { orderId: payment.order_id } });
    if (!attempt) throw new Error("PAYMENT_NOT_FOUND");
    if (attempt.amountPaise !== payment.amount || attempt.currency !== payment.currency) throw new Error("PAYMENT_AMOUNT_MISMATCH");

    if (attempt.status === "PAID") {
      if (attempt.paymentId !== payment.id) throw new Error("PAYMENT_MISMATCH");
      const registration = await tx.registration.findUnique({
        where: { userId_hackathonId: { userId: attempt.userId, hackathonId: attempt.hackathonId } },
      });
      if (!registration) throw new Error("REGISTRATION_NOT_FOUND");
      return registration;
    }
    if (attempt.status !== "CREATED") throw new Error("PAYMENT_NOT_OPEN");

    // Serialize seat checks across both free and paid registrations.
    await tx.$queryRaw`SELECT "id" FROM "hackathons" WHERE "id" = ${attempt.hackathonId} FOR UPDATE`;
    const hackathon = await tx.hackathon.findUnique({ where: { id: attempt.hackathonId } });
    if (!hackathon) throw new Error("NOT_FOUND");
    if (hackathon.registrationFeePaise !== attempt.amountPaise) throw new Error("FEE_CHANGED");
    if (hackathon.status === "ENDED") throw new Error("ENDED");
    const existing = await tx.registration.findUnique({
      where: { userId_hackathonId: { userId: attempt.userId, hackathonId: attempt.hackathonId } },
    });
    if (existing) throw new Error("ALREADY_REGISTERED");
    const count = await tx.registration.count({ where: { hackathonId: attempt.hackathonId } });
    if (count >= hackathon.maxRealParticipants) throw new Error("FULL_REFUND_REQUIRED");

    const registration = await tx.registration.create({ data: { userId: attempt.userId, hackathonId: attempt.hackathonId } });
    await tx.registrationPaymentOrder.update({
      where: { id: attempt.id },
      data: { status: "PAID", paymentId: payment.id },
    });
    return registration;
  }, { isolationLevel: "Serializable" });
}
