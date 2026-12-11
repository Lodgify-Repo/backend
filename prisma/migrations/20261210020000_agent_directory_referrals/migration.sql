ALTER TABLE "AgentProfile"
ADD COLUMN "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "areasServed" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "AgentReview" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentReview_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AgentReview_bookingId_key" ON "AgentReview"("bookingId");

CREATE INDEX "AgentReview_agentId_idx" ON "AgentReview"("agentId");

ALTER TABLE "AgentReview" ADD CONSTRAINT "AgentReview_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "AgentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AgentReview" ADD CONSTRAINT "AgentReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AgentReview" ADD CONSTRAINT "AgentReview_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ReferralLead" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "visitorKey" TEXT NOT NULL,
    "visitDay" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralLead_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReferralLead_agentId_idx" ON "ReferralLead"("agentId");

CREATE UNIQUE INDEX "ReferralLead_propertyId_agentId_visitorKey_visitDay_key" ON "ReferralLead"("propertyId", "agentId", "visitorKey", "visitDay");

ALTER TABLE "ReferralLead" ADD CONSTRAINT "ReferralLead_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReferralLead" ADD CONSTRAINT "ReferralLead_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
