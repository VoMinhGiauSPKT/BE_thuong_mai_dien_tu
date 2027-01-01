import { roundToDecimals } from '../../common/utils/number.util.js';
import type {
  SeatMapPrimitiveShape,
  SeatMapShape,
} from '../interfaces/seat-map-shape.interface.js';
import {
  HEX_COLOR_REGEX,
  SEAT_MAP_MAX_GROUP_SHAPES,
  SEAT_MAP_MAX_POINTS,
  SEAT_MAP_MIN_POINTS,
} from '../tickets.constants.js';

function isPercent(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 100
  );
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: string[]): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(obj).every((key) => allowedSet.has(key));
}

function isValidPrimitiveShape(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const shape = value as Record<string, unknown>;
  if (typeof shape.color !== 'string' || !HEX_COLOR_REGEX.test(shape.color)) {
    return false;
  }

  if (shape.type === 'polygon') {
    if (!hasOnlyKeys(shape, ['type', 'points', 'color'])) return false;
    if (!Array.isArray(shape.points)) return false;
    if (
      shape.points.length < SEAT_MAP_MIN_POINTS ||
      shape.points.length > SEAT_MAP_MAX_POINTS
    ) {
      return false;
    }
    return shape.points.every((point) => {
      if (!Array.isArray(point) || point.length !== 2) return false;
      const [x, y] = point as unknown[];
      return isPercent(x) && isPercent(y);
    });
  }

  if (shape.type === 'rect') {
    if (!hasOnlyKeys(shape, ['type', 'x', 'y', 'width', 'height', 'color'])) {
      return false;
    }
    return (
      isPercent(shape.x) &&
      isPercent(shape.y) &&
      isPercent(shape.width) &&
      isPercent(shape.height) &&
      shape.width > 0 &&
      shape.height > 0 &&
      shape.x + shape.width <= 100.01 &&
      shape.y + shape.height <= 100.01
    );
  }

  if (shape.type === 'ellipse') {
    if (!hasOnlyKeys(shape, ['type', 'cx', 'cy', 'rx', 'ry', 'color'])) {
      return false;
    }
    return (
      isPercent(shape.cx) &&
      isPercent(shape.cy) &&
      isPercent(shape.rx) &&
      isPercent(shape.ry) &&
      shape.rx > 0 &&
      shape.ry > 0 &&
      shape.rx <= 50 &&
      shape.ry <= 50
    );
  }

  return false;
}

export function isValidSeatMapShape(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const shape = value as Record<string, unknown>;
  if (shape.type === 'group') {
    if (typeof shape.color !== 'string' || !HEX_COLOR_REGEX.test(shape.color)) {
      return false;
    }
    if (!hasOnlyKeys(shape, ['type', 'color', 'shapes'])) return false;
    if (!Array.isArray(shape.shapes)) return false;
    if (
      shape.shapes.length < 1 ||
      shape.shapes.length > SEAT_MAP_MAX_GROUP_SHAPES
    ) {
      return false;
    }
    return shape.shapes.every((child) => isValidPrimitiveShape(child));
  }

  return isValidPrimitiveShape(value);
}

function normalizePrimitive(
  shape: SeatMapPrimitiveShape,
  color: string,
): SeatMapPrimitiveShape {
  if (shape.type === 'rect') {
    return {
      type: 'rect',
      x: roundToDecimals(shape.x),
      y: roundToDecimals(shape.y),
      width: roundToDecimals(shape.width),
      height: roundToDecimals(shape.height),
      color,
    };
  }
  if (shape.type === 'ellipse') {
    return {
      type: 'ellipse',
      cx: roundToDecimals(shape.cx),
      cy: roundToDecimals(shape.cy),
      rx: roundToDecimals(shape.rx),
      ry: roundToDecimals(shape.ry),
      color,
    };
  }
  return {
    type: 'polygon',
    points: shape.points.map(([x, y]) => [
      roundToDecimals(x),
      roundToDecimals(y),
    ]),
    color,
  };
}

export function normalizeSeatMapShape(
  shape: SeatMapShape | null,
): SeatMapShape | null {
  if (!shape) return null;
  const color = shape.color.toUpperCase();
  if (shape.type === 'group') {
    const normalized = shape.shapes.map((child) =>
      normalizePrimitive(child, color),
    );
    if (normalized.length === 1) {
      return normalized[0];
    }
    return {
      type: 'group',
      color,
      shapes: normalized,
    };
  }
  return normalizePrimitive(shape, color);
}
