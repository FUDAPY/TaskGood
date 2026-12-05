import { TasksService } from './tasks.service';
import { BadRequestException } from '@nestjs/common';
import { TaskStatus, TaskType } from './schemas/task.schema';

describe('TasksService - Recurrence Engine', () => {
  let service: TasksService;

  beforeEach(() => {
    // Instanciar con mocks mínimos para probar métodos puros de recurrencia
    const mockTaskModel: any = {};
    const mockUserModel: any = {};
    const mockWhatsappService: any = { sendMessage: jest.fn() };
    const mockPushService: any = { sendNotification: jest.fn() };

    service = new TasksService(
      mockTaskModel,
      mockUserModel,
      mockWhatsappService,
      mockPushService,
    );
  });

  describe('isDateMatchingRecurrence', () => {
    const startDate = '2026-11-21'; // Sábado 21 de Noviembre 2026

    it('debe rechazar fechas anteriores o iguales a la fecha de inicio', () => {
      expect(service.isDateMatchingRecurrence(TaskType.DIARIO, startDate, '2026-11-20')).toBe(false);
      expect(service.isDateMatchingRecurrence(TaskType.DIARIO, startDate, '2026-11-21')).toBe(false);
    });

    it('DIARIO: debe coincidir todos los días posteriores', () => {
      expect(service.isDateMatchingRecurrence(TaskType.DIARIO, startDate, '2026-11-22')).toBe(true);
      expect(service.isDateMatchingRecurrence(TaskType.DIARIO, startDate, '2026-11-23')).toBe(true);
      expect(service.isDateMatchingRecurrence(TaskType.DIARIO, startDate, '2026-12-01')).toBe(true);
    });

    it('SEMANAL: debe coincidir cada 7 días exactos (mismo día de la semana)', () => {
      expect(service.isDateMatchingRecurrence(TaskType.SEMANAL, startDate, '2026-11-28')).toBe(true); // +7 días
      expect(service.isDateMatchingRecurrence(TaskType.SEMANAL, startDate, '2026-12-05')).toBe(true); // +14 días
      expect(service.isDateMatchingRecurrence(TaskType.SEMANAL, startDate, '2026-12-12')).toBe(true); // +21 días
      expect(service.isDateMatchingRecurrence(TaskType.SEMANAL, startDate, '2026-11-29')).toBe(false); // +8 días
    });

    it('QUINCENAL: debe coincidir cada 15 días exactos', () => {
      expect(service.isDateMatchingRecurrence(TaskType.QUINCENAL, startDate, '2026-12-06')).toBe(true); // +15 días
      expect(service.isDateMatchingRecurrence(TaskType.QUINCENAL, startDate, '2026-12-21')).toBe(true); // +30 días
      expect(service.isDateMatchingRecurrence(TaskType.QUINCENAL, startDate, '2026-12-05')).toBe(false); // +14 días
      expect(service.isDateMatchingRecurrence(TaskType.QUINCENAL, startDate, '2026-12-07')).toBe(false); // +16 días
    });

    it('MENSUAL: debe coincidir el mismo día de cada mes', () => {
      expect(service.isDateMatchingRecurrence(TaskType.MENSUAL, startDate, '2026-12-21')).toBe(true);
      expect(service.isDateMatchingRecurrence(TaskType.MENSUAL, startDate, '2027-01-21')).toBe(true);
      expect(service.isDateMatchingRecurrence(TaskType.MENSUAL, startDate, '2026-12-22')).toBe(false);
    });

    it('COMUN: nunca debe generar recurrencia automática', () => {
      expect(service.isDateMatchingRecurrence(TaskType.COMUN, startDate, '2026-11-22')).toBe(false);
      expect(service.isDateMatchingRecurrence(TaskType.COMUN, startDate, '2026-11-28')).toBe(false);
    });
  });

  describe('Cálculo de fechas auxiliares', () => {
    it('getDaysDiff debe calcular la diferencia exacta en días', () => {
      expect(service.getDaysDiff('2026-11-21', '2026-11-28')).toBe(7);
      expect(service.getDaysDiff('2026-11-21', '2026-12-06')).toBe(15);
      expect(service.getDaysDiff('2026-11-28', '2026-11-21')).toBe(-7);
    });

    it('addDaysToDateString debe proyectar la fecha en formato YYYY-MM-DD', () => {
      expect(service.addDaysToDateString('2026-11-21', 7)).toBe('2026-11-28');
      expect(service.addDaysToDateString('2026-11-21', 15)).toBe('2026-12-06');
    });
  });

  describe('Filtrado de fechas del administrador', () => {
    it('calcula hoy según America/Asuncion, incluso antes de medianoche UTC', () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-05T02:00:00.000Z'));
      expect((service as any).getTodayString()).toBe('2026-12-04');
      jest.useRealTimers();
    });

    it('consulta los extremos del rango como días inclusivos', async () => {
      const exec = jest.fn().mockResolvedValue([]);
      const sort = jest.fn().mockReturnValue({ exec });
      const populateHistory = jest.fn().mockReturnValue({ sort });
      const populateUser = jest.fn().mockReturnValue({ populate: populateHistory });
      (service as any).taskModel.find = jest.fn().mockReturnValue({
        populate: populateUser,
      });
      jest.spyOn(service, 'ensureRecurringTasksForRange').mockResolvedValue();

      await service.findAllAdmin({ startDate: '2026-12-01', endDate: '2026-12-05' });

      expect((service as any).taskModel.find).toHaveBeenCalledWith({});
      expect((service as any).taskModel.find).toHaveBeenLastCalledWith({
        assignedDate: { $gte: '2026-12-01', $lte: '2026-12-05' },
      });
    });

    it('rechaza fechas inválidas o rangos invertidos', async () => {
      await expect(
        service.findAllAdmin({ startDate: '2026-02-30', endDate: '2026-03-01' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.findAllAdmin({ startDate: '2026-12-06', endDate: '2026-12-05' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('acepta filtros de rango opcionales en métricas conservando la respuesta', async () => {
      const exec = jest.fn().mockResolvedValue([
        { status: TaskStatus.PENDIENTE, assignedTo: { toString: () => 'user-1' } },
      ]);
      (service as any).taskModel.find = jest.fn().mockReturnValue({ exec });
      (service as any).userModel.find = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([{
          _id: { toString: () => 'user-1' },
          name: 'Usuario',
          email: 'usuario@example.test',
          role: 'funcionario',
        }]),
      });

      const stats = await service.getAdminStats('2026-12-01', '2026-12-05');

      expect((service as any).taskModel.find).toHaveBeenCalledWith({
        assignedDate: { $gte: '2026-12-01', $lte: '2026-12-05' },
      });
      expect(stats).toHaveProperty('overview');
      expect(stats).toHaveProperty('ranking');
      expect(stats.overview.total).toBe(1);
    });

    it('aplica el rango por defecto (últimos 15 días a +45) cuando no se proveen fechas', async () => {
      // 2026-12-05T10:00:00.000Z = 07:00 del 05/12/2026 en America/Asuncion (UTC-3)
      jest.useFakeTimers().setSystemTime(new Date('2026-12-05T10:00:00.000Z'));
      const exec = jest.fn().mockResolvedValue([]);
      const sort = jest.fn().mockReturnValue({ exec });
      const populateHistory = jest.fn().mockReturnValue({ sort });
      const populateUser = jest.fn().mockReturnValue({ populate: populateHistory });
      (service as any).taskModel.find = jest.fn().mockReturnValue({
        populate: populateUser,
      });
      jest.spyOn(service, 'ensureRecurringTasksForRange').mockResolvedValue();

      await service.findAllAdmin({});

      // hoy = 2026-12-05 (hora local Asunción) -> default start = hoy-15, end = hoy+45
      expect((service as any).ensureRecurringTasksForRange).toHaveBeenCalledWith('2026-11-20', '2027-01-19');
      expect((service as any).taskModel.find).toHaveBeenCalledWith({
        assignedDate: { $gte: '2026-11-20', $lte: '2027-01-19' },
      });
      jest.useRealTimers();
    });

    it('usa la fecha local de America/Asuncion para el rango por defecto antes de medianoche UTC', async () => {
      // 2026-12-05T02:00:00.000Z = 23:00 del 04/12/2026 en America/Asuncion (UTC-3)
      jest.useFakeTimers().setSystemTime(new Date('2026-12-05T02:00:00.000Z'));
      expect((service as any).getTodayString()).toBe('2026-12-04');
      jest.useRealTimers();
    });
  });
});
