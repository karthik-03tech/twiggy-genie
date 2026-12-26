"""Run with Python 3.11+ and mcp==1.29.0."""
import asyncio
import sys
import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

async def main(base):
    async with httpx.AsyncClient(timeout=30, trust_env=not base.startswith(('http://127.', 'http://localhost'))) as client:
        response = await client.post(base+'/api/eval/token', json={
            'diet':'veg','allergens':['peanut'],'city':'Bengaluru','budget':500})
        response.raise_for_status()
        client.headers['Authorization']='Bearer '+response.json()['token']
        async with streamable_http_client(base+(sys.argv[2] if len(sys.argv)>2 else '/mcp'),http_client=client) as (rx, tx, _):
            async with ClientSession(rx, tx) as session:
                await session.initialize()
                assert len((await session.list_tools()).tools)==8

                async def call(name, **args):
                    result=await session.call_tool(name,args)
                    assert not result.isError, result.content
                    print(name,'OK')
                    return result.structuredContent

                await call('search_restaurants', max_price=500)
                await call('get_menu', restaurant_id='R001')
                await call('add_to_cart', dish_id='D0001')
                assert (await call('view_cart'))['total']==343
                assert (await session.call_tool('place_order',{})).isError
                ticket=(await call('preview_order'))['confirmation_id']
                order=await call('place_order',confirmation_id=ticket)
                assert (await session.call_tool('place_order',{'confirmation_id':ticket})).isError
                await call('track_order',order_id=order['order_id'])
                assert (await call('cancel_order',order_id=order['order_id']))['status']=='CANCELLED'

asyncio.run(main(sys.argv[1].rstrip('/') if len(sys.argv)>1 else 'http://127.0.0.1:3000'))
