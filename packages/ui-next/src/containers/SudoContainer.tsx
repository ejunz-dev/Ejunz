import UserSudo from '../pages/user_sudo';
import { completeSudoRequests } from '../desktop/sudo';

export default function SudoContainer({ embedded, onComplete }: { embedded: boolean; onComplete: () => void }) {
  return (
    <div className="desk-sudo-container">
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
