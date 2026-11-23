import { useEffect } from "react";
import { Toaster, toast } from "sonner";

export function Notifications() {
  return (
    <Toaster
      className="app-toaster"
      position="bottom-center"
      closeButton
      containerAriaLabel="通知"
      toastOptions={{ closeButtonAriaLabel: "关闭通知" }}
    />
  );
}

export function useNoticeToast(message: string) {
  useEffect(() => {
    if (!message) return;
    const id = toast(message);
    return () => {
      toast.dismiss(id);
    };
  }, [message]);
}
