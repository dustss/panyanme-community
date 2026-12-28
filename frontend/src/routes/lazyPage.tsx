import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/** 路由级懒加载：支持 default 与命名 export 页面组件 */
export function lazyPage<T extends ComponentType<Record<string, unknown>>>(
  factory: () => Promise<{ default: T } | Record<string, T>>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    const mod = await factory();
    const Comp = "default" in mod ? mod.default : (Object.values(mod)[0] as T);
    return { default: Comp };
  });
}
