/* eslint-disable no-console */
/**
 * npm run owner:reset
 *
 * Restores the built-in platform owner account (`rikkuma`):
 *  - resets the password to a new random one (printed once)
 *  - clears 2FA (secret + backup codes) so the next login only needs the new password
 *  - forces a password change on first login and re-enables the owner tier
 *  - revokes every existing session for the account
 */
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { generateSnowflake } from '@nova/shared';
import { prisma } from '../src/db';

const OWNER_USERNAME = 'rikkuma';

async function main() {
  const password = crypto.randomBytes(12).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 10);
  let owner = await prisma.user.findFirst({ where: { platformOwner: true } });
  if (!owner) owner = await prisma.user.findUnique({ where: { username: OWNER_USERNAME } });
  if (!owner) {
    owner = await prisma.user.create({
      data: {
        id: generateSnowflake(),
        username: OWNER_USERNAME,
        discriminator: '0',
        email: 'owner@nova.local',
        passwordHash,
        globalName: 'Nova Owner',
        bio: 'Platform owner of Nova. Above every server owner, every role and every permission.',
        badges: ['staff', 'owner'],
        platformOwner: true,
        mustChangePassword: true,
        mfaEnabled: false,
        mfaSecret: null,
        mfaBackupCodes: [],
        verified: true,
      },
    });
    console.log('Created the built-in Nova Owner account.');
  } else {
    await prisma.user.update({
      where: { id: owner.id },
      data: {
        passwordHash,
        platformOwner: true,
        disabled: false,
        mustChangePassword: true,
        mfaEnabled: false,
        mfaSecret: null,
        mfaBackupCodes: [],
      },
    });
    console.log('Reset the built-in Nova Owner account.');
  }
  const revoked = await prisma.session.updateMany({ where: { userId: owner.id, revokedAt: null }, data: { revokedAt: new Date() } });
  await prisma.platformAuditLog.create({
    data: { id: generateSnowflake(), actorId: null, action: 'OWNER_RESET_CLI', targetType: 'USER', targetId: owner.id, after: { revokedSessions: revoked.count } },
  });
  console.log(`  Login:    ${owner.username} (or ${owner.email})`);
  console.log(`  Password: ${password}`);
  console.log('  2FA has been cleared. You will be asked to change the password on first login.');
}

main()
  .catch((err) => {
    console.error('owner:reset failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
