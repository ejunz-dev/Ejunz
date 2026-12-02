import UserSudo from '../../pages/user_sudo';
import { completeSudoRequests } from '../../desktop/sudo';

export default function SudoWindow({ embedded, onComplete }: { embedded: boolean; onComplete: () => void }) {
  return (
    <div className="desk-sudo-window">
      <UserSudo
        embedded={embedded}
        onComplete={() => {
          completeSudoRequests();
          onComplete();
        }}
      />
    </div>
  );
}
