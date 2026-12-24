import asyncio

import pytest

from syncwrite_ai.core.budget import RequestBudget
from syncwrite_ai.core.errors import ServiceError


async def test_completed_requests_do_not_exhaust_an_application_message_quota():
    budget = RequestBudget()
    for _ in range(40):
        async with budget.reserve("alice"):
            pass


async def test_busy_worker_queues_and_admits_the_next_request():
    budget = RequestBudget(max_active=1, max_waiting=2, wait_timeout=1)
    entered = asyncio.Event()

    async def queued():
        async with budget.reserve("bob"):
            entered.set()

    async with budget.reserve("alice"):
        task = asyncio.create_task(queued())
        await asyncio.sleep(0)
        assert not entered.is_set()
        assert not task.done()
    await task
    assert entered.is_set()


async def test_queue_overflow_is_service_busy_not_a_google_quota_error():
    budget = RequestBudget(max_active=1, max_waiting=1, wait_timeout=1)

    async def queued():
        async with budget.reserve("bob"):
            pass

    async with budget.reserve("alice"):
        task = asyncio.create_task(queued())
        await asyncio.sleep(0)
        with pytest.raises(ServiceError, match="agent_busy") as raised:
            async with budget.reserve("carol"):
                pass
        assert raised.value.status == 503
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    async with budget.reserve("carol"):
        pass


async def test_queue_timeout_and_cancellation_do_not_leak_capacity():
    budget = RequestBudget(max_active=1, max_waiting=1, wait_timeout=0.01)
    async with budget.reserve("alice"):
        with pytest.raises(ServiceError, match="agent_busy"):
            async with budget.reserve("bob"):
                pass
    async with budget.reserve("bob"):
        pass
