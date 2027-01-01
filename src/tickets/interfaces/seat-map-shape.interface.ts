export type SeatMapPoint = [number, number];

export interface SeatMapPolygonShape {
  type: 'polygon';
  points: SeatMapPoint[];
  color: string;
}

export interface SeatMapRectShape {
  type: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface SeatMapEllipseShape {
  type: 'ellipse';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  color: string;
}

export type SeatMapPrimitiveShape =
  | SeatMapPolygonShape
  | SeatMapRectShape
  | SeatMapEllipseShape;

export interface SeatMapGroupShape {
  type: 'group';
  color: string;
  shapes: SeatMapPrimitiveShape[];
}

export type SeatMapShape = SeatMapPrimitiveShape | SeatMapGroupShape;
