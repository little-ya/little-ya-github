<template>
    <page-view>
        <div class="px-[10px]">
            <div class="h-[45px] flex items-center">
                <Form action="/" class="flex-1">
                    <Search
                        shape="round"
                        v-model="search_value"
                        show-action
                        placeholder="请输入搜索关键词"
                        @search="onSearch"
                        @cancel="router.back()" />
                </Form>
            </div>
            <div>
                <div class="mt-[20px] font-bold">历史记录</div>
                <div class="flex flex-wrap">
                    <div v-for="(item, index) in historyList" :key="index"
                        class="ml-[8px] mt-[10px] border-solid border-1 border-gray-300 rounded-[25px] px-[10px] py-[2px]">
                        {{ item }}
                    </div>
                </div>
            </div>
            <div>
                <div class="mt-[20px] font-bold">猜你想搜</div>
                <div class="grid2 mt-[10px]">
                    <div>秋冬上衣</div>
                    <div>秋冬穿搭</div>
                    <div>百搭鞋子</div>
                    <div>秋冬外套女小个子</div>
                    <div>秋冬外套</div>
                    <div>围巾</div>
                </div>
            </div>
            <div>
                <div class="mt-[20px] font-bold">常用分类</div>
                <div class="grid mt-[10px]">
                    <div class="grid-items"
                        @click="router.push({ name: 'searchProductInfo', query: { classfication_id: item.id} })"
                        v-for="item in resultData" :key="item.id">{{
                            item.product_type }}</div>
                </div>
            </div>
        </div>
    </page-view>
</template>

<script setup>
import { Search, Form } from "vant"
import PageView from '@/components/PageView.vue'
import { useRouter } from "vue-router";
import API from '@/API';
import { ref, reactive } from 'vue';
const router = useRouter();

const resultData = ref([]);
const getAllList = () => {
    API.productClassfication.getAllList()
        .then(result => {
            resultData.value = result.data
        });
}
getAllList()

const historyList = ref([]);
const search_value = ref("")
const onSearch = () => {
    historyList.value.unshift(search_value.value);
    router.push({
        name: 'searchProductInfo',
        query: {
            searchValue: encodeURIComponent(search_value.value)
        }
    })

}

</script>
<script>
export default {
    components: { PageView },
    name: "Search"
}
</script>

<style lang="scss" scoped>
.grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    grid-row-gap: 15px;
    grid-column-gap: 10px;

    .grid-items {
        align-self: center;
        justify-self: center;
    }
}

.grid2 {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    grid-row-gap: 15px;

}
</style>