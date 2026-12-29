use std::sync::atomic::{AtomicBool, Ordering};

static CANCEL_FLAG: AtomicBool = AtomicBool::new(false);

/// Resets the cooperative cancellation flag before starting a long-running operation.
pub fn reset_cancel() {
    CANCEL_FLAG.store(false, Ordering::SeqCst);
}

/// Signals any running scan, thumbnail build, import, or export loop to stop cleanly.
pub fn request_cancel() {
    CANCEL_FLAG.store(true, Ordering::SeqCst);
}

/// Returns `true` when the user has requested cancellation of the active operation.
pub fn is_cancelled() -> bool {
    CANCEL_FLAG.load(Ordering::SeqCst)
}
