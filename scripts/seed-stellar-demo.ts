// Seeds a demo organization for a Stellar payroll contract, so a signer who
// signs in with Freighter lands on a dashboard that already has an organization,
// signers and employees. Organization creation from the UI is not built for
// Stellar: it deploys through the evm factory.
//
// Safe to run twice. It will not touch a remote database unless told to, because
// .env points DATABASE_URL at Neon and an accidental seed there is a real mess.
//
//   SEED_DATABASE_URL=postgresql://localhost:5432/dizburza_stellar_demo \
//   CHAIN_KIND=stellar PAYROLL_TOKEN_ADDRESS=<token C...> CHAIN_ID=1001 \
//   PAYROLL=<payroll C...> \
//   SIGNERS="G...:Ada Okafor,G...:Bayo Ade,G...:Chi Eze" \
//   EMPLOYEES="G...:Alice Johnson:250000,G...:Bob Smith:300000" \
//   npx tsx scripts/seed-stellar-demo.ts

const env = (name: string, fallback?: string) => {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const databaseUrl = env("SEED_DATABASE_URL");
const host = new URL(databaseUrl).hostname;
if (!["localhost", "127.0.0.1"].includes(host) && process.env.SEED_ALLOW_REMOTE !== "1") {
  throw new Error(
    `Refusing to seed ${host}. Set SEED_ALLOW_REMOTE=1 if that is really what you want.`
  );
}
// Before any app module is imported, since they read DATABASE_URL on load.
process.env.DATABASE_URL = databaseUrl;
process.env.DIRECT_DATABASE_URL = databaseUrl;

const { and, eq } = await import("drizzle-orm");
const { db } = await import("../src/db/client.js");
const { organizationMembers, organizations, users } = await import("../src/db/schema.js");
const { isValidAddress, normalizeAddress } = await import("../src/chains/address.js");
const { MembershipService } = await import("../src/services/membership.service.js");
const { TokenService } = await import("../src/services/token.service.js");
const { CryptoUtil } = await import("../src/utils/crypto.util.js");

type Person = { address: string; name: string; salary?: string };

const parse = (raw: string, withSalary: boolean): Person[] =>
  raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [address, name, salary] = entry.split(":").map((p) => p.trim());
      if (!address || !isValidAddress(address)) throw new Error(`Not a valid address: ${address}`);
      if (!name) throw new Error(`No name for ${address}`);
      if (withSalary && !salary) throw new Error(`No salary for ${name}`);
      return { address: normalizeAddress(address), name, salary };
    });

const payroll = normalizeAddress(env("PAYROLL"));
if (!isValidAddress(payroll)) throw new Error("PAYROLL is not a valid contract address");
const orgName = env("ORG_NAME", "Stellar Demo Co");
const signers = parse(env("SIGNERS"), false);
const employees = process.env.EMPLOYEES ? parse(process.env.EMPLOYEES, true) : [];
const quorum = Number(env("QUORUM", "2"));
if (quorum < 1 || quorum > signers.length) throw new Error("QUORUM must be between 1 and the number of signers");

// Reads the token's symbol and decimals from the chain and registers it, which
// is also what makes salaries below scale by the token's real precision.
const token = await TokenService.getDefault();
console.log(`token ${token.symbol} (${token.decimals} decimals) at ${token.address}`);

const people = [...signers, ...employees];
const userIds = new Map<string, string>();

for (const person of people) {
  const [first, ...rest] = person.name.split(" ");
  const surname = rest.join(" ") || first;
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.walletAddress, person.address)).limit(1);
  if (existing) {
    userIds.set(person.address, existing.id);
    continue;
  }
  const [created] = await db
    .insert(users)
    .values({
      walletAddress: person.address,
      username: `demo_${person.address.slice(1, 9).toLowerCase()}`,
      firstname: first,
      surname,
      fullName: person.name,
      email: `${first.toLowerCase()}@demo.dizburza.test`,
    })
    .returning({ id: users.id });
  userIds.set(person.address, created.id);
}

let [organization] = await db.select().from(organizations).where(eq(organizations.contractAddress, payroll)).limit(1);
if (!organization) {
  const slug = await CryptoUtil.generateUniqueSlug(orgName);
  [organization] = await db
    .insert(organizations)
    .values({
      name: orgName,
      slug,
      contractAddress: payroll,
      organizationHash: CryptoUtil.generateOrganizationHash({
        name: orgName,
        creatorAddress: signers[0].address,
        signers: signers.map((s) => s.address),
        timestamp: Date.now(),
      }),
      creatorAddress: signers[0].address,
      businessEmail: "demo@dizburza.test",
      quorum,
      payrollCurrency: token.symbol,
    })
    .returning();
}

const signerRows = await db
  .select({ address: organizationMembers.address })
  .from(organizationMembers)
  .where(and(eq(organizationMembers.organizationId, organization.id), eq(organizationMembers.role, "signer")));
const have = new Set(signerRows.map((r) => r.address));

for (const [index, signer] of signers.entries()) {
  const role = index === 0 ? "owner" : "signer";
  const [row] = await db
    .select({ id: organizationMembers.id })
    .from(organizationMembers)
    .where(and(eq(organizationMembers.organizationId, organization.id), eq(organizationMembers.address, signer.address), eq(organizationMembers.role, role)))
    .limit(1);
  if (row || (role === "signer" && have.has(signer.address))) continue;
  await MembershipService.insertMany([
    { organizationId: organization.id, userId: userIds.get(signer.address) ?? null, address: signer.address, name: signer.name, role },
  ]);
}

for (const employee of employees) {
  await MembershipService.upsert({
    organizationId: organization.id,
    userId: userIds.get(employee.address) ?? null,
    address: employee.address,
    name: employee.name,
    role: "employee",
    jobRole: "Staff",
    // Base units, scaled by the token's own decimals and never by an assumed six.
    salary: (await TokenService.parse(employee.salary!)).toString(),
  });
}

console.log(`\norganization "${organization.name}" /org/${organization.slug}`);
console.log(`contract     ${organization.contractAddress}`);
console.log(`signers      ${signers.map((s) => s.name).join(", ")} (quorum ${quorum})`);
console.log(`employees    ${employees.map((e) => e.name).join(", ") || "none"}`);
process.exit(0);
