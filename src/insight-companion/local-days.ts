import type { DateRange } from './date-picker-modal';

export function localDay(date: Date): string {
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${date.getFullYear()}-${month}-${day}`;
}

export function localDate(value: string): Date {
	return new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00:00' : value);
}

// Date inputs describe local calendar days. A bare ISO date parses as UTC.
export function localBounds(range: DateRange) {
	const start = localDate(range.startDate);
	const end = localDate(range.endDate);
	start.setHours(0, 0, 0, 0);
	end.setHours(23, 59, 59, 999);
	return { start, end };
}
