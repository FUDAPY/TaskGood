import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Task, TaskStatus, TaskType, User } from '../types';
import { apiFetch } from '../services/api';
import { JustificationModal } from '../components/JustificationModal';
import {
  BarChart3,
  Calendar as CalendarIcon,
  Filter,
  CheckCircle2,
  Clock,
  PlayCircle,
  XCircle,
  Repeat,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Trash2,
  Edit,
  Search,
  List,
  RefreshCw,
} from 'lucide-react';

const renderTaskTypeBadge = (type: TaskType | string) => {
  switch (type) {
    case TaskType.DIARIO:
    case 'diario':
      return (
        <span className="text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1">
          <Repeat className="w-2.5 h-2.5" />
          Diario
        </span>
      );
    case TaskType.SEMANAL:
    case 'semanal':
    case TaskType.PERMANENTE:
    case 'permanente':
      return (
        <span className="text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-2 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1">
          <Repeat className="w-2.5 h-2.5" />
          Semanal
        </span>
      );
    case TaskType.QUINCENAL:
    case 'quincenal':
      return (
        <span className="text-purple-400 bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1">
          <Repeat className="w-2.5 h-2.5" />
          Quincenal
        </span>
      );
    case TaskType.MENSUAL:
    case 'mensual':
      return (
        <span className="text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1">
          <Repeat className="w-2.5 h-2.5" />
          Mensual
        </span>
      );
    default:
      return <span className="text-slate-400 text-[10px]">Común</span>;
  }
};

const STATUS_COLUMNS = [
  { id: TaskStatus.PENDIENTE, label: 'Pendiente', color: 'border-amber-500/40 text-amber-400 bg-amber-500/10' },
  { id: TaskStatus.EN_PROCESO, label: 'En Proceso', color: 'border-blue-500/40 text-blue-400 bg-blue-500/10' },
  { id: TaskStatus.FINALIZADO, label: 'Finalizado', color: 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10' },
  { id: TaskStatus.RECHAZADO, label: 'Rechazado', color: 'border-rose-500/40 text-rose-400 bg-rose-500/10' },
];

interface StatsData {
  overview: {
    total: number;
    pendientes: number;
    enProceso: number;
    finalizadas: number;
    rechazadas: number;
  };
  ranking: Array<{
    id: string;
    name: string;
    email: string;
    role?: string;
    totalTasks: number;
    pendientes: number;
    enProceso: number;
    finalizadas: number;
    rechazadas: number;
  }>;
}

/** Fecha de HOY en zona horaria America/Asuncion (formato YYYY-MM-DD) */
const getTodayStringLocal = (): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Asuncion',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

/** Sumar días a una fecha YYYY-MM-DD (usa UTC para mover días calendario) */
const addDaysToDateString = (dateStr: string, days: number): string => {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/** Día de la semana (0=Dom..6=Sáb) en America/Asuncion */
const getWeekdayLocal = (date: Date): number => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Asuncion',
    weekday: 'short',
  }).formatToParts(date);
  const weekdayPart = parts.find((p) => p.type === 'weekday')?.value;
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[weekdayPart || 'Sun'] ?? 0;
};

const formatDateEs = (dateStr: string): string => {
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
};

export const AdminDashboard: React.FC = () => {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [funcionarios, setFuncionarios] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filtros — rango de fechas por defecto = HOY (America/Asuncion)
  const todayString = getTodayStringLocal();
  const [startDate, setStartDate] = useState<string>(todayString);
  const [endDate, setEndDate] = useState<string>(todayString);
  const [selectedStatus, setSelectedStatus] = useState<string>('');
  const [selectedFuncionario, setSelectedFuncionario] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileStatusTab, setMobileStatusTab] = useState<TaskStatus>(TaskStatus.PENDIENTE);

  // Vista activa: 'kanban' (por defecto) o 'calendar'
  const [viewMode, setViewMode] = useState<'kanban' | 'calendar'>('kanban');

  // Colapsar ranking en pantallas chicas
  const [collapsedRanking, setCollapsedRanking] = useState(false);

  // Mes de navegación para calendario (vista secundaria)
  const [currentDate, setCurrentDate] = useState(new Date());

  // Modales
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [justificationModal, setJustificationModal] = useState<{
    isOpen: boolean;
    taskId: string | null;
    targetStatus: TaskStatus | null;
    taskTitle: string;
  }>({ isOpen: false, taskId: null, targetStatus: null, taskTitle: '' });

  const buildQueryParams = useCallback(() => {
    const params = new URLSearchParams();
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    if (selectedStatus) params.append('status', selectedStatus);
    if (selectedFuncionario) params.append('funcionarioId', selectedFuncionario);
    return params.toString();
  }, [startDate, endDate, selectedStatus, selectedFuncionario]);

  const fetchData = async () => {
    try {
      setIsLoading(true);

      const [tasksRes, statsRes, funcRes] = await Promise.all([
        apiFetch<Task[]>(`/tasks/admin/all?${buildQueryParams()}`),
        apiFetch<StatsData>(`/tasks/admin/stats?${buildQueryParams()}`),
        apiFetch<User[]>('/users/funcionarios'),
      ]);

      setTasks(tasksRes);
      setStats(statsRes);
      setFuncionarios(funcRes);
    } catch (err: any) {
      console.error('Error cargando panel de administración:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const applyQuickRange = (kind: 'hoy' | 'semana' | 'mes' | 'limpiar') => {
    const today = getTodayStringLocal();
    switch (kind) {
      case 'hoy':
        setStartDate(today);
        setEndDate(today);
        break;
      case 'semana': {
        const weekday = getWeekdayLocal(new Date()); // 0=Dom..6=Sab
        const mondayOffset = weekday === 0 ? -6 : 1 - weekday; // días hasta el lunes
        setStartDate(addDaysToDateString(today, mondayOffset));
        setEndDate(addDaysToDateString(today, mondayOffset + 6));
        break;
      }
      case 'mes': {
        const y = new Date().getFullYear();
        const m = new Date().getMonth();
        const first = addDaysToDateString(
          `${y}-${String(m + 1).padStart(2, '0')}-01`,
          0,
        );
        const lastDay = new Date(y, m + 1, 0).getDate();
        const last = `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        setStartDate(first);
        setEndDate(last);
        break;
      }
      case 'limpiar':
        setStartDate('');
        setEndDate('');
        break;
    }
  };

  const rangeLabel = useMemo(() => {
    if (!startDate && !endDate) return 'TODO / HISTÓRICO COMPLETO';
    if (startDate && startDate === endDate) return `JORNADA DE HOY • ${formatDateEs(startDate)}`;
    return `DEL ${formatDateEs(startDate)} AL ${formatDateEs(endDate)}`;
  }, [startDate, endDate]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return tasks.filter((t) => {
      const matchStatus = !selectedStatus || t.status === selectedStatus;
      const matchFuncionario =
        !selectedFuncionario ||
        (t.assignedTo as any)?._id?.toString() === selectedFuncionario ||
        (t.assignedTo as any)?.id?.toString() === selectedFuncionario;
      const matchSearch =
        !q ||
        t.title.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q) ||
        (t.assignedTo as any)?.name?.toLowerCase().includes(q);
      return matchStatus && matchFuncionario && matchSearch;
    });
  }, [tasks, selectedStatus, selectedFuncionario, searchQuery]);

  const tasksByStatus = useMemo(() => {
    const grouped: Record<TaskStatus, Task[]> = {
      [TaskStatus.PENDIENTE]: [],
      [TaskStatus.EN_PROCESO]: [],
      [TaskStatus.FINALIZADO]: [],
      [TaskStatus.RECHAZADO]: [],
    };
    filteredTasks.forEach((t) => {
      grouped[t.status].push(t);
    });
    return grouped;
  }, [filteredTasks]);

  const handleDeleteTask = async (taskId: string) => {
    if (
      !confirm(
        '¿Confirma que desea eliminar esta tarea? Si es una tarea recurrente raíz, se cancelarán también sus ocurrencias futuras pendientes.',
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/tasks/${taskId}`, { method: 'DELETE' });
      setSelectedTask(null);
      fetchData();
    } catch (err: any) {
      alert(err?.message || 'Error al eliminar la tarea');
    }
  };

  const filterByFuncionario = (funcionarioId: string) => {
    setSelectedFuncionario(funcionarioId);
    setViewMode('kanban');
  };

  const clearFilters = () => {
    setStartDate(getTodayStringLocal());
    setEndDate(getTodayStringLocal());
    setSelectedStatus('');
    setSelectedFuncionario('');
    setSearchQuery('');
    setViewMode('kanban');
  };

  const handleStatusChangeRequest = (task: Task, newStatus: TaskStatus) => {
    if (task.status === newStatus) return;
    if (newStatus === TaskStatus.FINALIZADO || newStatus === TaskStatus.RECHAZADO) {
      setJustificationModal({
        isOpen: true,
        taskId: task._id,
        targetStatus: newStatus,
        taskTitle: task.title,
      });
    } else {
      executeStatusChange(task._id, newStatus);
    }
  };

  const executeStatusChange = async (taskId: string, newStatus: TaskStatus, justification?: string) => {
    try {
      const updated = await apiFetch<Task>(`/tasks/${taskId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus, justification }),
      });
      setTasks((prev) => prev.map((t) => (t._id === taskId ? updated : t)));
      setJustificationModal({ isOpen: false, taskId: null, targetStatus: null, taskTitle: '' });
      fetchData();
    } catch (err: any) {
      alert(err?.message || 'Error al actualizar el estado de la tarea.');
    }
  };

  useEffect(() => {
    fetchData();
  }, [buildQueryParams, fetchData]);

  // Generador de días del mes para el calendario (vista secundaria)
  const getMonthDays = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 es domingo
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const days: Array<{ day: number | null; dateString: string }> = [];

    for (let i = 0; i < firstDayIndex; i++) {
      days.push({ day: null, dateString: '' });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const monthStr = String(month + 1).padStart(2, '0');
      const dayStr = String(d).padStart(2, '0');
      days.push({
        day: d,
        dateString: `${year}-${monthStr}-${dayStr}`,
      });
    }

    return days;
  };

  const nextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const prevMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const monthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

interface TaskCardProps {
  task: Task;
}

/** Tarjeta de tarea del Kanban (escritorio) */
const TaskCard = ({ task }: TaskCardProps) => {
  const isRecurring = task.type !== TaskType.COMUN;
  const assigned = task.assignedTo as any;
  const assigneeName = assigned?.name || 'Sin asignar';
  const assigneeInitials = assigned?.name
    ? assigned.name
        .split(' ')
        .map((n: string) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    : '?';

  return (
    <div className="p-4 rounded-xl bg-slate-900 border border-slate-800/90 shadow hover:border-slate-700 transition-all group cursor-pointer">
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <h4 className="text-xs font-bold text-slate-200 group-hover:text-emerald-400 transition-colors leading-snug">
          {task.title}
        </h4>
        {renderTaskTypeBadge(task.type)}
      </div>

      <p className="text-[11px] text-slate-400 line-clamp-3 mb-3 leading-relaxed">
        {task.description || 'Sin descripción'}
      </p>

      <div className="flex items-center gap-2 mb-3">
        <span className="flex items-center gap-1.5 text-[10px] text-slate-400">
          <div className="w-5 h-5 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-200">
            {assigneeInitials}
          </div>
          <span className="truncate block max-w-[120px]">{assigneeName}</span>
        </span>
        {isRecurring && (
          <span className="flex items-center gap-1 text-[10px] text-amber-400">
            <Repeat className="w-3 h-3 shrink-0" />
            <span className="text-[10px]">⇄</span>
          </span>
        )}
        <span className="ml-auto text-[10px] text-slate-500 font-mono">
          {task.assignedDate}
        </span>
      </div>

      {task.justification && (
        <button
          onClick={() => setSelectedTask(task)}
          className="text-[10px] text-emerald-400 hover:text-emerald-300 underline flex items-center gap-1"
          title="Ver justificación de auditoría"
        >
          Ver justificación
        </button>
      )}

      <div className="pt-2 border-t border-slate-800/60 mt-2 flex items-center justify-between gap-1">
        <span className="text-[10px] text-slate-500 font-medium">Mover a:</span>
        <div className="flex items-center gap-1">
          {task.status !== TaskStatus.PENDIENTE && (
            <button
              onClick={() => handleStatusChangeRequest(task, TaskStatus.PENDIENTE)}
              title="Mover a Pendiente"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-amber-400 text-[10px]"
            >
              <Clock className="w-3.5 h-3.5" />
            </button>
          )}
          {task.status !== TaskStatus.EN_PROCESO && (
            <button
              onClick={() => handleStatusChangeRequest(task, TaskStatus.EN_PROCESO)}
              title="Mover a En Proceso"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-blue-400 text-[10px]"
            >
              <PlayCircle className="w-3.5 h-3.5" />
            </button>
          )}
          {task.status !== TaskStatus.FINALIZADO && (
            <button
              onClick={() => handleStatusChangeRequest(task, TaskStatus.FINALIZADO)}
              title="Finalizar (Requiere Justificación)"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-emerald-400 text-[10px]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
            </button>
          )}
          {task.status !== TaskStatus.RECHAZADO && (
            <button
              onClick={() => handleStatusChangeRequest(task, TaskStatus.RECHAZADO)}
              title="Rechazar (Requiere Justificación)"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-rose-400 text-[10px]"
            >
              <XCircle className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => setSelectedTask(task)}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 text-[10px]"
            title="Ficha / Editar"
          >
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => handleDeleteTask(task._id)}
            className="p-1.5 rounded hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 text-[10px]"
            title="Eliminar"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

/** Tarjeta de tarea del Kanban (móvil) */
const TaskCardMobile = ({ task }: TaskCardProps) => {
  const isRecurring = task.type !== TaskType.COMUN;
  const assigned = task.assignedTo as any;
  const assigneeName = assigned?.name || 'Sin asignar';

  return (
    <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-md relative">
      <div className="flex items-start justify-between gap-2 mb-2">
        <h3 className="font-bold text-slate-100 text-sm leading-snug">{task.title}</h3>
        {renderTaskTypeBadge(task.type)}
      </div>
      <p className="text-xs text-slate-400 mb-3 leading-relaxed line-clamp-3">
        {task.description || 'Sin descripción detallada.'}
      </p>
      <div className="flex items-center gap-3 text-[10px] text-slate-400 mb-3">
        <span>{assigneeName}</span>
        {isRecurring && (
          <span className="flex items-center gap-1 text-amber-400">
            <Repeat className="w-3 h-3 shrink-0" />
            <span className="text-[10px]">⇄</span>
          </span>
        )}
        <span className="font-mono">{task.assignedDate}</span>
      </div>
      {task.justification && (
        <div className="mb-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
          <span className="font-semibold text-slate-400 block mb-1">Justificación registrada:</span>
          <p className="text-slate-300 italic">{task.justification}</p>
        </div>
      )}
      <div className="border-t border-slate-800/80 pt-3 flex flex-wrap gap-2">
        {STATUS_COLUMNS.map((col) => (
          <button
            key={col.id}
            disabled={task.status === col.id}
            onClick={() => handleStatusChangeRequest(task, col.id)}
            className={`text-[11px] px-3 py-1.5 rounded-lg font-semibold transition-all ${
              task.status === col.id
                ? 'bg-slate-800 text-slate-500 cursor-default'
                : 'bg-slate-950 border border-slate-700 text-slate-300 hover:text-emerald-400 hover:border-emerald-500/40'
            }`}
          >
            Pasar a {col.label}
          </button>
        ))}
        <button
          onClick={() => setSelectedTask(task)}
          className="text-[11px] px-3 py-1.5 rounded-lg font-semibold transition-all bg-slate-950 border border-slate-700 text-slate-300 hover:text-emerald-400"
        >
          Ficha
        </button>
      </div>
    </div>
  );
};

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      {/* Cabecera del Panel Administrador */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider block mb-1">
            Pipeline de Tareas &bull; Panel Administrador
          </span>
          <h1 className="text-2xl font-black text-slate-100 tracking-tight">
            Tablero Kanban
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {rangeLabel}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setViewMode('kanban')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              viewMode === 'kanban'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950/40'
                : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <List className="w-3.5 h-3.5 shrink-0 mr-1.5" />
            Tablero Pipeline
          </button>
          <button
            onClick={() => setViewMode('calendar')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              viewMode === 'calendar'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950/40'
                : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <CalendarIcon className="w-3.5 h-3.5 shrink-0 mr-1.5" />
            Calendario
          </button>
        </div>

        <div className="flex items-center gap-2 ml-auto sm:ml-0">
          <button
            onClick={fetchData}
            disabled={isLoading}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300 hover:text-emerald-400 hover:border-emerald-500/30 transition-all shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Actualizar
          </button>
        </div>
      </div>

      {/* Tarjetas de Estadísticas Globales */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 mb-8">
          <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-sm">
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-semibold uppercase">Total Tareas</span>
              <BarChart3 className="w-4 h-4 text-emerald-400" />
            </div>
            <span className="text-2xl font-black text-slate-100 font-mono">
              {stats.overview.total}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-sm">
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-semibold uppercase">Pendientes</span>
              <Clock className="w-4 h-4 text-amber-400" />
            </div>
            <span className="text-2xl font-black text-amber-400 font-mono">
              {stats.overview.pendientes}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-sm">
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-semibold uppercase">En Proceso</span>
              <PlayCircle className="w-4 h-4 text-blue-400" />
            </div>
            <span className="text-2xl font-black text-blue-400 font-mono">
              {stats.overview.enProceso}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-sm">
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-semibold uppercase">Finalizadas</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <span className="text-2xl font-black text-emerald-400 font-mono">
              {stats.overview.finalizadas}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-sm col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-semibold uppercase">Rechazadas</span>
              <XCircle className="w-4 h-4 text-rose-400" />
            </div>
            <span className="text-2xl font-black text-rose-400 font-mono">
              {stats.overview.rechazadas}
            </span>
          </div>
        </div>
      )}

      {/* Ranking de Carga Laboral (Equipo Completo) — colapsable */}
      {stats && stats.ranking.length > 0 && (
        <div className="mb-6 rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
          <div className="p-4 flex items-center justify-between bg-slate-950/60 border-b border-slate-800 cursor-pointer" onClick={() => setCollapsedRanking(!collapsedRanking)}>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-200 uppercase tracking-wider">
                Ranking de Carga Laboral (Equipo Completo)
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>Total miembros: {stats.ranking.length}</span>
              <span className={`text-slate-600 ${collapsedRanking ? 'rotate-180' : ''}`}>
                {collapsedRanking ? 'Expandir' : 'Contraer'}
              </span>
            </div>
          </div>

          {!collapsedRanking && (
            <div className="p-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {stats.ranking.map((func, index) => (
                  <div
                    key={func.id}
                    className={`p-3 rounded-xl bg-slate-950/80 border flex items-center justify-between transition-colors ${
                      selectedFuncionario === func.id
                        ? 'border-emerald-500/60 bg-emerald-500/5'
                        : 'border-slate-800/80'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center font-bold text-[10px] font-mono">
                        #{index + 1}
                      </span>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => filterByFuncionario(func.id)}
                          aria-pressed={selectedFuncionario === func.id}
                          title={`Filtrar pipeline por ${func.name}`}
                          className="text-xs font-bold text-slate-200 block text-left truncate hover:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          {func.name}
                        </button>
                        {func.role && (
                          <span
                            className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded ${
                              func.role === 'admin'
                                ? 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                                : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            }`}
                          >
                            {func.role}
                          </span>
                        )}
                        <span className="text-[10px] text-slate-500 block truncate">
                          {func.email}
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="text-sm font-bold font-mono text-emerald-400">
                        {func.totalTasks}
                      </span>
                      <span className="text-[9px] text-slate-400 block">
                        {func.finalizadas} finalizadas
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              {selectedFuncionario && (
                <button
                  onClick={clearFilters}
                  className="mt-3 text-xs text-rose-400 hover:underline font-semibold flex items-center gap-1"
                >
                  <XCircle className="w-3 h-3" /> Ver todo el equipo
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Barra de Filtros Inteligente */}
      <div className="mb-6 p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5 text-xs text-slate-400 font-semibold uppercase mr-2">
          <Filter className="w-3.5 h-3.5 text-emerald-400" />
          <span>Filtros:</span>
        </div>

        {/* Rango de fechas */}
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            placeholder="Desde"
            className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-300 text-xs focus:outline-none focus:border-emerald-500"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            placeholder="Hasta"
            className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-300 text-xs focus:outline-none focus:border-emerald-500"
          />
          <div className="flex -space-x-1">
            <button
              onClick={() => applyQuickRange('hoy')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                (!startDate && !endDate) || (startDate === endDate && startDate === getTodayStringLocal())
                  ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                  : 'bg-slate-950 border-slate-700 text-slate-400 hover:bg-slate-800'
              }`}
            >
              Hoy
            </button>
            <button
              onClick={() => applyQuickRange('semana')}
              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border bg-slate-950 border-slate-700 text-slate-400 hover:bg-slate-800 transition-colors"
            >
              Esta semana
            </button>
            <button
              onClick={() => applyQuickRange('mes')}
              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border bg-slate-950 border-slate-700 text-slate-400 hover:bg-slate-800 transition-colors"
            >
              Este mes
            </button>
            <button
              onClick={() => applyQuickRange('limpiar')}
              className="px-2.5 py-1 rounded-lg text-[10px] font-bold border bg-slate-950 border-slate-700 text-slate-400 hover:bg-slate-800 transition-colors"
            >
              Todo
            </button>
          </div>
        </div>

        <div className="h-5 w-px bg-slate-700 mx-1"></div>

        {/* Buscador rápido */}
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar título, descripción o funcionario..."
            className="pl-9 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-300 text-xs focus:outline-none focus:border-emerald-500 w-64"
          />
        </div>

        {/* Estado */}
        <select
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
          className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-300 text-xs focus:outline-none focus:border-emerald-500"
        >
          <option value="">Todos los Estados</option>
          <option value={TaskStatus.PENDIENTE}>Pendiente</option>
          <option value={TaskStatus.EN_PROCESO}>En Proceso</option>
          <option value={TaskStatus.FINALIZADO}>Finalizado</option>
          <option value={TaskStatus.RECHAZADO}>Rechazado</option>
        </select>

        {/* Usuario */}
        <select
          value={selectedFuncionario}
          onChange={(e) => setSelectedFuncionario(e.target.value)}
          className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-300 text-xs focus:outline-none focus:border-emerald-500"
        >
          <option value="">Todos los Usuarios</option>
          {funcionarios.map((f) => {
            const uid = f._id || f.id || '';
            return (
              <option key={uid} value={uid}>
                {f.name} ({f.role.toUpperCase()})
              </option>
            );
          })}
        </select>

        {(startDate || endDate || selectedStatus || selectedFuncionario || searchQuery) && (
          <button
            onClick={clearFilters}
            className="text-xs text-rose-400 hover:underline font-semibold ml-auto"
          >
            Limpiar todo
          </button>
        )}
      </div>

      {/* Tablero Kanban (Vista Principal) */}
      {viewMode === 'kanban' ? (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden shadow-xl">
          <div className="hidden md:grid md:grid-cols-4 gap-4 items-start">
            {STATUS_COLUMNS.map((col) => {
              const colTasks = tasksByStatus[col.id];
              return (
                <div key={col.id} className="rounded-2xl bg-slate-900/60 border border-slate-800/80 p-4 flex flex-col min-h-[600px]">
                  <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-800">
                    <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg ${col.color}`}>
                      {col.label}
                    </span>
                    <span className="text-xs font-mono font-bold text-slate-400">{colTasks.length}</span>
                  </div>
                  <div className="space-y-3 flex-1 overflow-y-auto">
                    {colTasks.map((task) => (
                      <TaskCard key={task._id} task={task} />
                    ))}
                    {colTasks.length === 0 && (
                      <div className="h-32 flex items-center justify-center text-[11px] text-slate-600 border border-dashed border-slate-800/70 rounded-xl">
                        Sin tareas
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Móvil: pestañas rápidas por estado + lista vertical */}
          <div className="md:hidden space-y-4">
            <div className="flex items-center justify-between gap-1 bg-slate-900/80 p-1.5 rounded-xl border border-slate-800 overflow-x-auto">
              {STATUS_COLUMNS.map((col) => {
                const count = tasksByStatus[col.id].length;
                return (
                  <button
                    key={col.id}
                    onClick={() => setMobileStatusTab(col.id)}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex items-center justify-center gap-1.5 ${
                      mobileStatusTab === col.id
                        ? 'bg-slate-800 text-emerald-400 shadow-sm border border-slate-700'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>{col.label}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-950 font-mono">{count}</span>
                  </button>
                );
              })}
            </div>
            <div className="space-y-3">
              {tasksByStatus[mobileStatusTab].map((task) => (
                <TaskCardMobile key={task._id} task={task} />
              ))}
              {tasksByStatus[mobileStatusTab].length === 0 && (
                <div className="text-center py-12 text-slate-500 text-xs">No hay tareas en esta columna.</div>
              )}
            </div>
          </div>
        </div>
      ) : (
        {/* Vista Calendario (secundaria - planificación mensual) */}
        <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden shadow-xl">
          {/* Cabecera del Mes (Calendario) */}
          <div className="p-4 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-emerald-400" />
              <span>
                {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
              </span>
            </h3>
            <div className="flex items-center gap-1">
              <button
                onClick={prevMonth}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-slate-200"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={nextMonth}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-slate-200"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Días de la semana */}
          <div className="grid grid-cols-7 border-b border-slate-800 bg-slate-950/30 text-center text-[11px] font-bold text-slate-400 py-2.5">
            <span>DOM</span>
            <span>LUN</span>
            <span>MAR</span>
            <span>MIÉ</span>
            <span>JUE</span>
            <span>VIE</span>
            <span>SÁB</span>
          </div>

          {/* Celdas del Mes */}
          <div className="grid grid-cols-7 auto-rows-fr gap-px bg-slate-800">
            {getMonthDays().map((item, idx) => {
              const dayTasks = item.dateString
                ? tasks.filter((t) => t.assignedDate === item.dateString)
                : [];
              return (
                <div
                  key={idx}
                  className={`bg-slate-900 min-h-[110px] p-2 flex flex-col ${
                    item.day === null ? 'opacity-30 pointer-events-none' : ''
                  }`}
                >
                  <span className="text-xs font-mono font-bold text-slate-400 mb-1.5">
                    {item.day}
                  </span>
                  <div className="space-y-1 overflow-y-auto flex-1">
                    {dayTasks.map((task) => (
                      <button
                        key={task._id}
                        onClick={() => setSelectedTask(task)}
                        className={`w-full text-left p-1.5 rounded-md text-[10px] font-semibold truncate block transition-all ${
                          task.status === TaskStatus.FINALIZADO
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : task.status === TaskStatus.RECHAZADO
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            : task.status === TaskStatus.EN_PROCESO
                            ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-1">
                          <span className="truncate">{task.title}</span>
                          {task.type !== TaskType.COMUN && (
                            <Repeat className="w-2.5 h-2.5 shrink-0 opacity-75" />
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal de Detalle e Historial Inmutable de la Tarea */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-6 sm:p-7 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <span className="text-[10px] font-mono text-emerald-400 uppercase font-semibold">
                  Ficha Histórica Inmutable
                </span>
                <h3 className="text-lg font-bold text-slate-100">{selectedTask.title}</h3>
              </div>
              <button
                onClick={() => setSelectedTask(null)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                <div>
                  <span className="text-slate-500 font-semibold mr-2">Funcionario Asignado:</span>
                  <span className="text-slate-200 font-medium">
                    {selectedTask.assignedTo?.name} ({selectedTask.assignedTo?.email})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold mr-2">Fecha Programada:</span>
                  <span className="text-slate-200 font-mono font-medium">{selectedTask.assignedDate}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold mr-2">Tipo de Tarea:</span>
                  <span className="text-slate-200 capitalize font-medium">
                    {selectedTask.type === TaskType.DIARIO
                      ? 'Diario (Se repite todos los días)'
                      : selectedTask.type === TaskType.SEMANAL || selectedTask.type === TaskType.PERMANENTE
                      ? 'Semanal (Mismo día cada semana)'
                      : selectedTask.type === TaskType.QUINCENAL
                      ? 'Quincenal (Cada 15 días)'
                      : selectedTask.type === TaskType.MENSUAL
                      ? 'Mensual (Mismo día cada mes)'
                      : 'Común (Única vez)'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold mr-2">Estado Actual:</span>
                  <span className="text-slate-200 uppercase font-bold">{selectedTask.status}</span>
                </div>
              </div>

              <div>
                <span className="text-slate-400 font-bold block mb-1">Descripción:</span>
                <p className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 leading-relaxed">
                  {selectedTask.description || 'Sin descripción ingresada.'}
                </p>
              </div>

              {/* Justificación del funcionario */}
              {selectedTask.justification && (
                <div>
                  <span className="text-emerald-400 font-bold block mb-1">
                     Justificación Registrada:
                  </span>
                  <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-500/30 text-emerald-200 italic leading-relaxed">
                    "{selectedTask.justification}"
                  </div>
                </div>
              )}

              {/* Historial Inmutable de Cambios */}
              <div>
                <span className="text-slate-400 font-bold block mb-2">Trazabilidad de Estados:</span>
                <div className="space-y-2 border-l-2 border-slate-800 ml-2 pl-3">
                  {selectedTask.history?.map((h, i) => (
                    <div key={i} className="text-[11px] relative">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-200 uppercase">{h.status}</span>
                        <span className="text-slate-500 font-mono">
                          {new Date(h.changedAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-slate-400 italic mt-0.5">{h.justification}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between">
              <button
                onClick={() => handleDeleteTask(selectedTask._id)}
                className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                title="Eliminar tarea de la base de datos"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar Tarea</span>
              </button>
              <button
                onClick={() => setSelectedTask(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Justificación Obligatoria */}
      <JustificationModal
        isOpen={justificationModal.isOpen}
        targetStatus={justificationModal.targetStatus}
        taskTitle={justificationModal.taskTitle}
        onConfirm={async (justification) => {
          if (justificationModal.taskId && justificationModal.targetStatus) {
            await executeStatusChange(
              justificationModal.taskId,
              justificationModal.targetStatus,
              justification,
            );
          }
        }}
        onCancel={() => {
          setJustificationModal({ isOpen: false, taskId: null, targetStatus: null, taskTitle: '' });
        }}
      />
    </div>
  );
};
