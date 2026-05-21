import { cn } from "@/lib/utils";

interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
  padding?: "none" | "sm" | "default";
}

export function PageContainer({
  children,
  className,
  padding = "default",
}: PageContainerProps) {
  const paddingClass = {
    none: "",
    sm: "px-3 py-4",
    default: "px-4 py-6",
  };

  return (
    <div className={cn("mx-auto w-full max-w-2xl md:max-w-7xl", paddingClass[padding], className)}>
      {children}
    </div>
  );
}
