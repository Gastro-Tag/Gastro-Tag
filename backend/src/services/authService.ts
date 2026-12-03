import bcrypt from 'bcryptjs';
import { prisma } from '../prisma/client';
import { AppError, Errors } from '../utils/errors';
import { verifyRefreshToken } from '../utils/jwt';
import { SessionService } from './sessionService';

// Mesma mensagem para e-mail inexistente, conta desativada e senha errada: não revela quais contas existem.
const invalidCredentials = () => new AppError('E-mail ou senha incorretos.', 401, 'INVALID_CREDENTIALS');

// Hash fixo (mesmo custo) para comparar quando não há conta utilizável: a resposta leva o mesmo tempo
// e o tempo não revela quais e-mails têm conta (mesmo padrão do PIN em operatorService).
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('conta-inexistente', 12);

export const AuthService = {
  async login(email: string, password: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    const matches = await bcrypt.compare(password, user?.active ? user.passwordHash : DUMMY_PASSWORD_HASH);
    if (!user || !user.active || !matches) throw invalidCredentials();

    const tokens = await SessionService.start(user);
    return {
      ...tokens,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    };
  },

  async refresh(refreshToken: string) {
    return SessionService.rotate(refreshToken);
  },

  async logout(refreshToken: string): Promise<void> {
    await SessionService.revoke(verifyRefreshToken(refreshToken).sid);
  },

  async changePassword(userId: string, sid: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw Errors.unauthorized();
    // 422, e não 401: o frontend trataria 401 como sessão expirada e tentaria renovar.
    if (!await bcrypt.compare(currentPassword, user.passwordHash)) throw Errors.validation('Senha atual incorreta.');
    if (currentPassword === newPassword) throw Errors.validation('A nova senha precisa ser diferente da atual.');

    await prisma.user.update({ where: { id: userId }, data: { passwordHash: await AuthService.hashPassword(newPassword) } });
    await SessionService.revokeAll(userId, sid);
  },

  async verifyAdmin(email: string, password: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { email } });
    const usable = Boolean(user?.active && user.role === 'ADMIN');
    const matches = await bcrypt.compare(password, usable ? user!.passwordHash : DUMMY_PASSWORD_HASH);
    if (!usable || !matches) throw new AppError('Credenciais de administrador inválidas.', 403, 'FORBIDDEN');
  },

  /** Conta logada no formato do login (`id`, `name`, `email`, `role`). O middleware já conferiu sessão e conta ativa. */
  async currentUser(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId }, select: { id: true, name: true, email: true, role: true },
    });
    if (!user) throw Errors.unauthorized();
    return user;
  },

  async hashPassword(plain: string): Promise<string> {
    return bcrypt.hash(plain, 12);
  },
};
